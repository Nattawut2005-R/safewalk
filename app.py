import base64
import hashlib
import hmac
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
import boto3
import requests
from flask import Flask, jsonify, request
from supabase import Client, create_client

app = Flask(__name__)

# --- Environment Variables ---
SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    or os.environ.get("SUPABASE_SERVICE_KEY")
    or os.environ.get("SUPABASE_ANON_KEY")
    or os.environ.get("SUPABASE_KEY", "")
)

LINE_CHANNEL_ACCESS_TOKEN = os.environ.get("LINE_CHANNEL_ACCESS_TOKEN", "")
LINE_CHANNEL_SECRET = os.environ.get("LINE_CHANNEL_SECRET", "")
LINE_ALERT_TO = os.environ.get("LINE_ALERT_TO", "").strip()

R2_ACCOUNT_ID = os.environ.get("R2_ACCOUNT_ID", "")
R2_ACCESS_KEY_ID = os.environ.get("R2_ACCESS_KEY_ID", "")
R2_SECRET_ACCESS_KEY = os.environ.get("R2_SECRET_ACCESS_KEY", "")
R2_BUCKET_NAME = os.environ.get("R2_BUCKET_NAME", "safewalk-images")
R2_PUBLIC_BASE_URL = os.environ.get("R2_PUBLIC_BASE_URL", "").rstrip("/")

WEB_APP_URL = os.environ.get("WEB_APP_URL", "https://safewalk-ashen.vercel.app").rstrip("/")

DEFAULT_LAT = 13.7138
DEFAULT_LNG = 100.5364
TH_TZ = timezone(timedelta(hours=7))

CATEGORY_MAP = {
    "ควันบุหรี่": "smoke",
    "สูบบุหรี่ในพื้นที่ห้ามสูบ": "smoke",
    "บุหรี่": "smoke",
    "smoke": "smoke",
    "ไฟทางดับ": "dark",
    "ไฟทางดับ / ทางเดินมืด": "dark",
    "ทางมืด": "dark",
    "dark": "dark",
    "กีดขวาง": "block",
    "ขายของปิดถนน / ตั้งเต็นท์": "block",
    "ปิดถนน": "block",
    "ตั้งเต็นท์": "block",
    "block": "block",
    "อื่นๆ": "other",
    "other": "other",
}

CATEGORY_THAI_LABEL = {
    "smoke": "สูบบุหรี่ในพื้นที่ห้ามสูบ",
    "dark": "ไฟทางดับ / ทางเดินมืด",
    "block": "ขายของปิดถนน / ตั้งเต็นท์",
    "other": "อื่นๆ",
}

supabase: Client | None = None
if SUPABASE_URL and SUPABASE_KEY:
    supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

s3_r2 = None
if R2_ACCOUNT_ID and R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY:
    s3_r2 = boto3.client(
        "s3",
        endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
        aws_access_key_id=R2_ACCESS_KEY_ID,
        aws_secret_access_key=R2_SECRET_ACCESS_KEY,
        region_name="auto",
    )

sessions: dict[str, dict] = {}


def generate_hazard_id() -> str:
    return f"RMUTK-{uuid.uuid4().hex[:6].upper()}"


def new_session() -> dict:
    return {
        "step": "step_photo",
        "category": None,
        "description": "",
        "lat": None,
        "lng": None,
        "image_url": "",
    }


def get_session(user_id: str) -> dict:
    if user_id not in sessions:
        sessions[user_id] = new_session()
    return sessions[user_id]


def format_th_datetime(iso_str: str | None) -> str:
    if not iso_str:
        return datetime.now(TH_TZ).strftime("%d/%m/%Y %H:%M น.")
    try:
        dt = datetime.fromisoformat(str(iso_str).replace("Z", "+00:00")).astimezone(TH_TZ)
        return dt.strftime("%d/%m/%Y %H:%M น.")
    except Exception:
        return str(iso_str)


def format_card_datetime(dt: datetime | None = None) -> str:
    current = (dt or datetime.now(TH_TZ)).astimezone(TH_TZ)
    return current.strftime("%d %b %y %I:%M %p")


def verify_line_signature(body_bytes: bytes, signature: str) -> bool:
    if not LINE_CHANNEL_SECRET:
        return True
    if not signature:
        return False
    digest = hmac.new(
        LINE_CHANNEL_SECRET.encode("utf-8"),
        body_bytes,
        hashlib.sha256,
    ).digest()
    expected = base64.b64encode(digest).decode("utf-8")
    return hmac.compare_digest(expected, signature)


def send_line_messages(
    reply_token: str,
    messages: list[dict],
    quick_items: list[dict] | None = None,
    fallback_text: str | None = None,
) -> None:
    if not reply_token or not LINE_CHANNEL_ACCESS_TOKEN or not messages:
        print("[LINE reply skipped]: missing reply_token, token, or messages")
        return
    cloned = [dict(m) for m in messages[:5]]
    if quick_items:
        cloned[-1]["quickReply"] = {"items": quick_items}
    try:
        resp = requests.post(
            "https://api.line.me/v2/bot/message/reply",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {LINE_CHANNEL_ACCESS_TOKEN}",
            },
            json={
                "replyToken": reply_token,
                "messages": cloned,
            },
            timeout=10,
        )
        print("[LINE reply]:", resp.status_code, resp.text)
        if resp.status_code >= 400 and fallback_text:
            fb_msg: dict = {"type": "text", "text": fallback_text}
            if quick_items:
                fb_msg["quickReply"] = {"items": quick_items}
            requests.post(
                "https://api.line.me/v2/bot/message/reply",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {LINE_CHANNEL_ACCESS_TOKEN}",
                },
                json={"replyToken": reply_token, "messages": [fb_msg]},
                timeout=10,
            )
    except Exception as exc:
        print("[LINE reply error]:", exc)


def send_line_message(reply_token: str, text: str, quick_items: list[dict] | None = None) -> None:
    send_line_messages(reply_token, [{"type": "text", "text": text}], quick_items=quick_items)


def build_report_success_flex(
    hazard_id: str,
    category_label: str,
    lat: float,
    lng: float,
    created_text: str,
    map_url: str,
) -> dict:
    return {
        "type": "flex",
        "altText": f"แจ้งเหตุสำเร็จ - {hazard_id}",
        "contents": {
            "type": "bubble",
            "styles": {
                "body": {"backgroundColor": "#FFFFFF"},
                "footer": {"backgroundColor": "#FFFFFF"},
            },
            "body": {
                "type": "box",
                "layout": "vertical",
                "paddingAll": "20px",
                "spacing": "sm",
                "contents": [
                    {
                        "type": "text",
                        "text": "แจ้งเหตุสำเร็จ",
                        "color": "#16A34A",
                        "weight": "bold",
                        "size": "md",
                    },
                    {
                        "type": "text",
                        "text": hazard_id,
                        "color": "#111827",
                        "weight": "bold",
                        "size": "xl",
                        "margin": "sm",
                    },
                    {
                        "type": "text",
                        "text": category_label,
                        "color": "#111827",
                        "weight": "bold",
                        "size": "md",
                        "margin": "xs",
                    },
                    {
                        "type": "text",
                        "text": created_text,
                        "color": "#9CA3AF",
                        "size": "xs",
                        "margin": "sm",
                    },
                    {
                        "type": "separator",
                        "margin": "lg",
                        "color": "#E5E7EB",
                    },
                    {
                        "type": "box",
                        "layout": "horizontal",
                        "margin": "lg",
                        "contents": [
                            {
                                "type": "text",
                                "text": "สถานะ",
                                "color": "#9CA3AF",
                                "size": "sm",
                                "flex": 4,
                            },
                            {
                                "type": "text",
                                "text": "กำลังดำเนินการ",
                                "color": "#111827",
                                "size": "sm",
                                "align": "end",
                                "flex": 6,
                            },
                        ],
                    },
                    {
                        "type": "box",
                        "layout": "horizontal",
                        "margin": "md",
                        "contents": [
                            {
                                "type": "text",
                                "text": "พิกัดทางเดิน",
                                "color": "#9CA3AF",
                                "size": "sm",
                                "flex": 4,
                            },
                            {
                                "type": "text",
                                "text": f"{lat:.5f}, {lng:.5f}",
                                "color": "#111827",
                                "size": "sm",
                                "align": "end",
                                "wrap": True,
                                "flex": 6,
                            },
                        ],
                    },
                ],
            },
            "footer": {
                "type": "box",
                "layout": "vertical",
                "paddingTop": "4px",
                "paddingBottom": "18px",
                "paddingStart": "20px",
                "paddingEnd": "20px",
                "contents": [
                    {
                        "type": "button",
                        "style": "link",
                        "height": "sm",
                        "action": {
                            "type": "uri",
                            "label": "ดูหมุดบนแผนที่ SafeWalk",
                            "uri": map_url,
                        },
                    }
                ],
            },
        },
    }


def build_tracking_status_flex(
    matched_id: str,
    cat_label: str,
    created_th: str,
    desc: str,
    is_resolved: bool,
    res_votes: int,
    unres_votes: int,
    map_url: str,
) -> dict:
    if is_resolved:
        pill_text = "ขั้นที่ 3: แก้ไขเรียบร้อยแล้ว"
        pill_bg = "#DCFCE7"
        pill_color = "#15803D"
        step3_bg = "#16A34A"
        step3_icon = "✓"
        step3_title_color = "#111827"
        step3_sub = "เรื่องแจ้งได้รับการแก้ไขเรียบร้อยแล้ว"
    else:
        pill_text = "ขั้นที่ 2: กำลังดำเนินการ"
        pill_bg = "#FEF3C7"
        pill_color = "#B45309"
        step3_bg = "#D1D5DB"
        step3_icon = "3"
        step3_title_color = "#9CA3AF"
        step3_sub = "รอการยืนยันหรือโหวตว่าแก้ไขแล้ว"

    def step_block(
        circle_bg: str,
        icon_char: str,
        title_str: str,
        title_col: str,
        sub_str: str,
    ) -> dict:
        return {
            "type": "box",
            "layout": "horizontal",
            "spacing": "md",
            "margin": "lg",
            "contents": [
                {
                    "type": "box",
                    "layout": "vertical",
                    "width": "24px",
                    "height": "24px",
                    "cornerRadius": "12px",
                    "backgroundColor": circle_bg,
                    "justifyContent": "center",
                    "alignItems": "center",
                    "contents": [
                        {
                            "type": "text",
                            "text": icon_char,
                            "color": "#FFFFFF",
                            "size": "xs",
                            "weight": "bold",
                            "align": "center",
                        }
                    ],
                },
                {
                    "type": "box",
                    "layout": "vertical",
                    "flex": 1,
                    "spacing": "xs",
                    "contents": [
                        {
                            "type": "text",
                            "text": title_str,
                            "color": title_col,
                            "size": "sm",
                            "weight": "bold",
                            "wrap": True,
                        },
                        {
                            "type": "text",
                            "text": sub_str,
                            "color": "#6B7280",
                            "size": "xs",
                            "wrap": True,
                        },
                    ],
                },
            ],
        }

    return {
        "type": "flex",
        "altText": f"ติดตามเรื่อง {matched_id} · {pill_text}",
        "contents": {
            "type": "bubble",
            "styles": {
                "body": {"backgroundColor": "#FFFFFF"},
                "footer": {"backgroundColor": "#FFFFFF"},
            },
            "body": {
                "type": "box",
                "layout": "vertical",
                "paddingAll": "18px",
                "spacing": "xs",
                "contents": [
                    {
                        "type": "text",
                        "text": f"รหัส {matched_id} · {cat_label}",
                        "color": "#111827",
                        "weight": "bold",
                        "size": "md",
                        "wrap": True,
                    },
                    {
                        "type": "box",
                        "layout": "horizontal",
                        "margin": "sm",
                        "contents": [
                            {
                                "type": "box",
                                "layout": "vertical",
                                "backgroundColor": pill_bg,
                                "cornerRadius": "99px",
                                "paddingTop": "4px",
                                "paddingBottom": "4px",
                                "paddingStart": "10px",
                                "paddingEnd": "10px",
                                "contents": [
                                    {
                                        "type": "text",
                                        "text": pill_text,
                                        "color": pill_color,
                                        "size": "xs",
                                        "weight": "bold",
                                    }
                                ],
                            }
                        ],
                    },
                    step_block(
                        circle_bg="#16A34A",
                        icon_char="✓",
                        title_str="ขั้นที่ 1: รับเรื่องเข้าระบบแล้ว",
                        title_col="#111827",
                        sub_str=f"แจ้งเวลา {created_th} · {desc}",
                    ),
                    step_block(
                        circle_bg="#16A34A",
                        icon_char="✓" if is_resolved else "2",
                        title_str="ขั้นที่ 2: กำลังดำเนินการ / ตรวจสอบพื้นที่",
                        title_col="#15803D" if not is_resolved else "#111827",
                        sub_str=f"ผลโหวตจากผู้ใช้งาน: แก้ไขแล้ว {res_votes} · ยังไม่แก้ไข {unres_votes}",
                    ),
                    step_block(
                        circle_bg=step3_bg,
                        icon_char=step3_icon,
                        title_str="ขั้นที่ 3: แก้ไขเรียบร้อยแล้ว",
                        title_col=step3_title_color,
                        sub_str=step3_sub,
                    ),
                ],
            },
            "footer": {
                "type": "box",
                "layout": "vertical",
                "paddingTop": "4px",
                "paddingBottom": "16px",
                "paddingStart": "18px",
                "paddingEnd": "18px",
                "contents": [
                    {
                        "type": "box",
                        "layout": "vertical",
                        "borderColor": "#16A34A",
                        "borderWidth": "1px",
                        "cornerRadius": "99px",
                        "paddingTop": "8px",
                        "paddingBottom": "8px",
                        "justifyContent": "center",
                        "alignItems": "center",
                        "action": {
                            "type": "uri",
                            "label": "ดูตำแหน่งบนแผนที่",
                            "uri": map_url,
                        },
                        "contents": [
                            {
                                "type": "text",
                                "text": "📍 ดูตำแหน่งบนแผนที่",
                                "color": "#15803D",
                                "size": "sm",
                                "weight": "bold",
                                "align": "center",
                            }
                        ],
                    }
                ],
            },
        },
    }


def qr_photo() -> list[dict]:
    return [
        {"type": "action", "action": {"type": "camera", "label": "ถ่ายรูป"}},
        {"type": "action", "action": {"type": "cameraRoll", "label": "แนบรูปจากอัลบั้ม"}},
        {"type": "action", "action": {"type": "message", "label": "ไม่แนบรูป", "text": "ไม่แนบรูป"}},
    ]


def qr_category() -> list[dict]:
    labels = ["ควันบุหรี่", "ไฟทางดับ", "กีดขวาง", "อื่นๆ"]
    return [
        {"type": "action", "action": {"type": "message", "label": lbl, "text": lbl}}
        for lbl in labels
    ]


def qr_location() -> list[dict]:
    return [
        {"type": "action", "action": {"type": "location", "label": "📍 ปักหมุดตำแหน่ง"}},
    ]


def qr_restart() -> list[dict]:
    return [
        {"type": "action", "action": {"type": "message", "label": "แจ้งเหตุเพิ่มเติม", "text": "เริ่มแจ้งเหตุ"}},
        {"type": "action", "action": {"type": "message", "label": "ติดตามเรื่องที่แจ้ง", "text": "ติดตามเรื่องที่แจ้ง"}},
        {"type": "action", "action": {"type": "message", "label": "🔍 เช็กควันตอนนี้", "text": "เช็กควัน"}},
    ]


def qr_tracking() -> list[dict]:
    return [
        {"type": "action", "action": {"type": "message", "label": "ยกเลิก", "text": "ยกเลิก"}},
        {"type": "action", "action": {"type": "message", "label": "เริ่มแจ้งเหตุ", "text": "เริ่มแจ้งเหตุ"}},
    ]


def qr_smoke_check() -> list[dict]:
    return [
        {"type": "action", "action": {"type": "message", "label": "🔍 เช็กควันอีกครั้ง", "text": "เช็กควัน"}},
        {"type": "action", "action": {"type": "message", "label": "เริ่มแจ้งเหตุ", "text": "เริ่มแจ้งเหตุ"}},
    ]


def build_tracking_status_reply(raw_code: str) -> tuple[dict, str]:
    code = raw_code.strip()
    if not supabase:
        msg = "⚠️ ยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูลครับ"
        return {"type": "text", "text": msg}, msg

    res = supabase.table("hazards").select("*").ilike("id", code).execute()
    rows = res.data or []
    if not rows:
        msg = (
            f"❌ ไม่พบข้อมูลรหัส {code.upper()} ในระบบครับ\n"
            "กรุณาตรวจสอบตัวอักษรและตัวเลขอีกครั้ง (เช่น RMUTK-33C526)"
        )
        return {"type": "text", "text": msg}, msg

    item = rows[0]
    matched_id = str(item.get("id") or code.upper())
    cat_key = str(item.get("category") or "").lower()
    cat_label = CATEGORY_THAI_LABEL.get(cat_key, item.get("category") or "จุดเสี่ยง")
    is_resolved = bool(item.get("is_resolved"))
    res_votes = int(item.get("resolved_votes") or 0)
    unres_votes = int(item.get("unresolved_votes") or 0)
    created_th = format_th_datetime(item.get("created_at"))
    desc = item.get("description") or "-"
    map_link = f"{WEB_APP_URL}/?id={matched_id}"

    flex_msg = build_tracking_status_flex(
        matched_id=matched_id,
        cat_label=cat_label,
        created_th=created_th,
        desc=desc,
        is_resolved=is_resolved,
        res_votes=res_votes,
        unres_votes=unres_votes,
        map_url=map_link,
    )
    fallback_txt = (
        f"รหัส {matched_id} · {cat_label}\n"
        f"สถานะ: {'ขั้นที่ 3: แก้ไขเรียบร้อยแล้ว' if is_resolved else 'ขั้นที่ 2: กำลังดำเนินการ'}\n"
        f"แจ้งเวลา {created_th} · {desc}\n"
        f"ผลโหวต: แก้ไขแล้ว {res_votes} · ยังไม่แก้ไข {unres_votes}\n"
        f"ดูตำแหน่งบนแผนที่: {map_link}"
    )
    return flex_msg, fallback_txt


def upload_line_image_to_r2(message_id: str) -> str:
    if not s3_r2 or not R2_PUBLIC_BASE_URL:
        raise RuntimeError("ยังไม่ได้ตั้งค่า R2 ใน Render")

    content_url = f"https://api-data.line.me/v2/bot/message/{message_id}/content"
    headers = {"Authorization": f"Bearer {LINE_CHANNEL_ACCESS_TOKEN}"}
    resp = requests.get(content_url, headers=headers, timeout=20)
    resp.raise_for_status()

    content_type = (resp.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip()
    ext = "jpg"
    if "png" in content_type:
        ext = "png"
    elif "webp" in content_type:
        ext = "webp"
    elif "gif" in content_type:
        ext = "gif"

    key = f"hazards/line-{int(time.time())}-{uuid.uuid4().hex[:8]}.{ext}"
    s3_r2.put_object(
        Bucket=R2_BUCKET_NAME,
        Key=key,
        Body=resp.content,
        ContentType=content_type,
    )
    return f"{R2_PUBLIC_BASE_URL}/{key}"


def insert_hazard(session: dict) -> str:
    if not supabase:
        raise RuntimeError("ยังไม่ได้ตั้งค่า SUPABASE_URL หรือ SUPABASE_KEY")

    hazard_id = generate_hazard_id()
    lat = float(session["lat"]) if session.get("lat") is not None else DEFAULT_LAT
    lng = float(session["lng"]) if session.get("lng") is not None else DEFAULT_LNG
    cat = session.get("category") or "other"
    desc = (session.get("description") or "").strip() or CATEGORY_THAI_LABEL.get(cat, "แจ้งจุดเสี่ยง")

    payload = {
        "id": hazard_id,
        "category": cat,
        "description": desc,
        "lat": lat,
        "lng": lng,
        "image_url": session.get("image_url") or "",
        "is_resolved": False,
        "resolved_votes": 0,
        "unresolved_votes": 0,
    }
    res = supabase.table("hazards").insert(payload).execute()
    if getattr(res, "error", None):
        raise RuntimeError(str(res.error))
    return hazard_id


def ask_step_photo(reply_token: str) -> None:
    send_line_message(
        reply_token,
        'คุณสามารถแจ้งเหตุที่พบ ใน มทร.กรุงเทพ ได้เลยครับ\nสามารถส่งรูปภาพเข้ามา หรือเลือก "ไม่แนบรูป" ได้ด้านล่างครับ',
        quick_items=qr_photo(),
    )


def ask_step_category(reply_token: str, prefix: str = "") -> None:
    msg = (f"{prefix}\n" if prefix else "") + "ขั้นต่อไป: กรุณาเลือกเรื่อง/เหตุการณ์ที่ต้องการแจ้งครับ 👇"
    send_line_message(reply_token, msg, quick_items=qr_category())


def ask_step_location(reply_token: str, cat_label: str) -> None:
    send_line_message(
        reply_token,
        f"เลือกเรื่อง \"{cat_label}\" เรียบร้อยครับ\nขั้นสุดท้าย: กดปุ่ม \"📍 ปักหมุดตำแหน่ง\" ด้านล่างเพื่อส่งจุดเกิดเหตุ (หรือพิมพ์รายละเอียดเพิ่มเติมก่อนปักหมุดได้เลยครับ)",
        quick_items=qr_location(),
    )


ALERT_THRESHOLD = float(os.environ.get("SENSOR_ALERT_THRESHOLD", "400"))
ALERT_MAX_VALUE = float(os.environ.get("SENSOR_ALERT_MAX_VALUE", "4095"))
ALERT_COOLDOWN_SEC = int(os.environ.get("SENSOR_ALERT_COOLDOWN_SEC", "600"))
last_alert_sent_at: dict[str, float] = {}


def build_smoke_status_flex(
    device_id: str,
    val: float,
    lat,
    lng,
    updated_at: str,
    map_url: str,
) -> dict:
    if val >= ALERT_THRESHOLD:
        banner_bg = "#FEE2E2"
        num_bg = "#FCA5A5"
        accent = "#991B1B"
        status_title = "เกินเกณฑ์"
        status_sub = f"ค่าควัน >= {ALERT_THRESHOLD:g} · พิกัด {lat}, {lng}"
    elif val >= 300:
        banner_bg = "#FACC15"
        num_bg = "#EAB308"
        accent = "#713F12"
        status_title = "เฝ้าระวัง"
        status_sub = f"ช่วง 300–399 · พิกัด {lat}, {lng}"
    else:
        banner_bg = "#DCFCE7"
        num_bg = "#86EFAC"
        accent = "#14532D"
        status_title = "ปกติ"
        status_sub = f"ต่ำกว่า 300 · พิกัด {lat}, {lng}"

    return {
        "type": "flex",
        "altText": f"ค่าควัน {device_id}: {val:g} ({status_title})",
        "contents": {
            "type": "bubble",
            "styles": {
                "footer": {"backgroundColor": "#FFFFFF"},
            },
            "body": {
                "type": "box",
                "layout": "vertical",
                "paddingAll": "0px",
                "contents": [
                    {
                        "type": "box",
                        "layout": "horizontal",
                        "backgroundColor": "#FFFFFF",
                        "paddingAll": "12px",
                        "contents": [
                            {
                                "type": "text",
                                "text": f"● {device_id}",
                                "weight": "bold",
                                "size": "sm",
                                "color": "#111827",
                                "flex": 7,
                            },
                            {
                                "type": "text",
                                "text": updated_at,
                                "size": "xs",
                                "color": "#6B7280",
                                "align": "end",
                                "flex": 5,
                            },
                        ],
                    },
                    {
                        "type": "box",
                        "layout": "horizontal",
                        "backgroundColor": banner_bg,
                        "paddingAll": "14px",
                        "alignItems": "center",
                        "spacing": "md",
                        "contents": [
                            {
                                "type": "box",
                                "layout": "vertical",
                                "backgroundColor": num_bg,
                                "cornerRadius": "8px",
                                "paddingAll": "8px",
                                "flex": 0,
                                "contents": [
                                    {
                                        "type": "text",
                                        "text": f"{val:g}",
                                        "weight": "bold",
                                        "size": "xl",
                                        "color": accent,
                                        "align": "center",
                                    },
                                    {
                                        "type": "text",
                                        "text": "MQ-2",
                                        "size": "xs",
                                        "weight": "bold",
                                        "color": accent,
                                        "align": "center",
                                    },
                                ],
                            },
                            {
                                "type": "box",
                                "layout": "vertical",
                                "flex": 1,
                                "contents": [
                                    {
                                        "type": "text",
                                        "text": status_title,
                                        "weight": "bold",
                                        "size": "lg",
                                        "color": accent,
                                    },
                                    {
                                        "type": "text",
                                        "text": status_sub,
                                        "size": "xs",
                                        "color": accent,
                                        "wrap": True,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            },
            "footer": {
                "type": "box",
                "layout": "vertical",
                "paddingAll": "10px",
                "contents": [
                    {
                        "type": "button",
                        "style": "link",
                        "height": "sm",
                        "action": {
                            "type": "uri",
                            "label": "ดูบนแผนที่ SafeWalk",
                            "uri": map_url,
                        },
                    }
                ],
            },
        },
    }


def build_smoke_alert_flex(
    device_id: str,
    val: float,
    lat,
    lng,
    updated_at: str,
    map_url: str,
) -> dict:
    # แยกการ์ดแจ้งเตือนควันสูงให้ต่างจากตอนกด "เช็กควัน" ปกติ
    return {
        "type": "flex",
        "altText": f"แจ้งเตือนควันเกินเกณฑ์: {val:g} ({device_id})",
        "contents": {
            "type": "bubble",
            "styles": {
                "header": {"backgroundColor": "#991B1B"},
                "body": {"backgroundColor": "#FFF5F5"},
                "footer": {"backgroundColor": "#FFFFFF"},
            },
            "header": {
                "type": "box",
                "layout": "vertical",
                "paddingAll": "14px",
                "contents": [
                    {
                        "type": "text",
                        "text": "แจ้งเตือนตรวจพบควันเกินเกณฑ์",
                        "color": "#FFFFFF",
                        "weight": "bold",
                        "size": "md",
                    },
                    {
                        "type": "text",
                        "text": f"อุปกรณ์ {device_id} · เกณฑ์ >= {ALERT_THRESHOLD:g}",
                        "color": "#FECACA",
                        "size": "xs",
                        "margin": "xs",
                    },
                ],
            },
            "body": {
                "type": "box",
                "layout": "vertical",
                "paddingAll": "16px",
                "spacing": "sm",
                "contents": [
                    {
                        "type": "text",
                        "text": f"ค่าควัน {val:g}",
                        "color": "#DC2626",
                        "weight": "bold",
                        "size": "xxl",
                    },
                    {
                        "type": "text",
                        "text": f"เวลาตรวจพบ: {updated_at}",
                        "color": "#6B7280",
                        "size": "xs",
                    },
                    {
                        "type": "separator",
                        "margin": "md",
                        "color": "#FECACA",
                    },
                    {
                        "type": "box",
                        "layout": "horizontal",
                        "margin": "md",
                        "contents": [
                            {
                                "type": "text",
                                "text": "พิกัดเซนเซอร์",
                                "color": "#6B7280",
                                "size": "sm",
                                "flex": 4,
                            },
                            {
                                "type": "text",
                                "text": f"{lat}, {lng}",
                                "color": "#111827",
                                "size": "sm",
                                "align": "end",
                                "wrap": True,
                                "flex": 6,
                            },
                        ],
                    },
                ],
            },
            "footer": {
                "type": "box",
                "layout": "vertical",
                "paddingAll": "10px",
                "contents": [
                    {
                        "type": "button",
                        "style": "primary",
                        "color": "#DC2626",
                        "height": "sm",
                        "action": {
                            "type": "uri",
                            "label": "ดูจุดเสี่ยงบนแผนที่ SafeWalk",
                            "uri": map_url,
                        },
                    }
                ],
            },
        },
    }


def _fetch_latest_sensor_row(device_id: str) -> dict | None:
    if not supabase:
        return None
    for order_col in ("created_at", "id"):
        try:
            res = (
                supabase.table("sensor_readings")
                .select("*")
                .eq("device_id", device_id)
                .order(order_col, desc=True)
                .limit(1)
                .execute()
            )
            rows = res.data or []
            if rows:
                return rows[0]
        except Exception as exc:
            print(f"[_fetch_latest_sensor_row order={order_col} error]:", exc)
    return None


def build_latest_smoke_reply(device_id: str = "ESP32_SAFEWALK_01") -> tuple[dict, str]:
    if not supabase:
        msg = "⚠️ ยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูล Supabase ครับ"
        return {"type": "text", "text": msg}, msg

    row = _fetch_latest_sensor_row(device_id)
    if not row:
        msg = f"ยังไม่มีข้อมูลค่าควันจากอุปกรณ์ {device_id} ครับ"
        return {"type": "text", "text": msg}, msg

    val = float(row.get("smoke_value") or 0)
    lat = row.get("latitude", DEFAULT_LAT)
    lng = row.get("longitude", DEFAULT_LNG)
    updated_at = format_th_datetime(row.get("created_at"))
    dev_name = str(row.get("device_id") or device_id)

    flex_msg = build_smoke_status_flex(
        device_id=dev_name,
        val=val,
        lat=lat,
        lng=lng,
        updated_at=updated_at,
        map_url=WEB_APP_URL,
    )
    fallback_txt = (
        f"📊 ค่าควันล่าสุด ({dev_name})\n"
        f"• ค่าควัน: {val:g} (เกณฑ์เตือน {ALERT_THRESHOLD:g})\n"
        f"• พิกัด: {lat}, {lng}\n"
        f"• อัปเดตเมื่อ: {updated_at}\n"
        f"🗺️ ดูบนแผนที่: {WEB_APP_URL}"
    )
    return flex_msg, fallback_txt


def process_event(event: dict) -> None:
    event_type = event.get("type")
    user_id = (event.get("source") or {}).get("userId")
    if not user_id:
        return

    reply_token = event.get("replyToken", "")

    if event_type == "follow":
        sessions[user_id] = new_session()
        ask_step_photo(reply_token)
        return

    if event_type != "message":
        return

    msg = event.get("message") or {}
    msg_type = msg.get("type")
    sess = get_session(user_id)

    if msg_type == "text":
        raw_text = (msg.get("text") or "").strip()

        if raw_text == "ยกเลิก":
            sessions[user_id] = new_session()
            send_line_message(
                reply_token,
                "ยกเลิกรายการเรียบร้อยแล้วครับ พิมพ์ \"แจ้งเหตุ\" เพื่อเริ่มใหม่ หรือกด \"ติดตามเรื่องที่แจ้ง\" ได้เลยครับ",
                quick_items=qr_restart(),
            )
            return

        if raw_text == "ติดตามเรื่องที่แจ้ง":
            sess["step"] = "tracking"
            send_line_message(
                reply_token,
                "🔎 กรุณากรอกรหัสติดตามเรื่องที่แจ้งเข้ามาได้เลยครับ\nตัวอย่าง: RMUTK-33C526",
                quick_items=qr_tracking(),
            )
            return

        if any(k in raw_text for k in ("เช็กควัน", "เช็คควัน", "ค่าควัน")):
            smoke_msg, fallback_txt = build_latest_smoke_reply()
            send_line_messages(reply_token, [smoke_msg], quick_items=qr_smoke_check(), fallback_text=fallback_txt)
            return

        if raw_text in ("เริ่มใหม่", "เริ่มแจ้งเหตุ", "แจ้งเหตุ"):
            sessions[user_id] = new_session()
            ask_step_photo(reply_token)
            return

    if sess.get("step") == "done":
        sessions[user_id] = new_session()
        sess = sessions[user_id]

    step = sess.get("step")

    if step == "tracking":
        if msg_type == "text":
            code_text = (msg.get("text") or "").strip()
            status_msg, fallback_txt = build_tracking_status_reply(code_text)
            sessions[user_id] = new_session()
            send_line_messages(
                reply_token,
                [status_msg],
                quick_items=qr_restart(),
                fallback_text=fallback_txt,
            )
            return

        send_line_message(
            reply_token,
            "กรุณาพิมพ์รหัสติดตามเรื่อง เช่น RMUTK-33C526 (หรือกด \"ยกเลิก\") ครับ",
            quick_items=qr_tracking(),
        )
        return

    if step == "step_photo":
        if msg_type == "image":
            try:
                image_url = upload_line_image_to_r2(msg.get("id", ""))
                sess["image_url"] = image_url
                sess["step"] = "step_category"
                ask_step_category(reply_token, "บันทึกรูปภาพเรียบร้อยแล้วครับ ✅")
            except Exception as exc:
                print("[R2 upload error]:", exc)
                sess["image_url"] = ""
                sess["step"] = "step_category"
                ask_step_category(reply_token, "รับทราบครับ (ข้ามการแนบรูป)")
            return

        if msg_type == "text":
            text = (msg.get("text") or "").strip()
            if text in ("ไม่แนบรูป", "ข้าม", "ไม่ส่งรูป"):
                sess["image_url"] = ""
                sess["step"] = "step_category"
                ask_step_category(reply_token, "รับทราบครับ ไม่แนบรูปภาพ")
                return

        ask_step_photo(reply_token)
        return

    if step == "step_category":
        if msg_type == "text":
            text = (msg.get("text") or "").strip()
            lower = text.lower()
            if lower in CATEGORY_MAP:
                cat_key = CATEGORY_MAP[lower]
                sess["category"] = cat_key
                sess["step"] = "step_location"
                ask_step_location(reply_token, CATEGORY_THAI_LABEL[cat_key])
                return

        send_line_message(
            reply_token,
            "กรุณากดเลือกประเภทเหตุการณ์จากปุ่มด้านล่างก่อนครับ 👇",
            quick_items=qr_category(),
        )
        return

    if step == "step_location":
        if msg_type == "location":
            sess["lat"] = msg.get("latitude", DEFAULT_LAT)
            sess["lng"] = msg.get("longitude", DEFAULT_LNG)
            addr = (msg.get("address") or "").strip()
            if addr and not sess.get("description"):
                sess["description"] = addr

            try:
                hazard_id = insert_hazard(sess)
                cat_label = CATEGORY_THAI_LABEL.get(sess.get("category") or "other", "อื่นๆ")
                lat_val = float(sess["lat"])
                lng_val = float(sess["lng"])
                sess["step"] = "done"

                flex_card = build_report_success_flex(
                    hazard_id=hazard_id,
                    category_label=cat_label,
                    lat=lat_val,
                    lng=lng_val,
                    created_text=format_card_datetime(),
                    map_url=f"{WEB_APP_URL}/?id={hazard_id}",
                )
                send_line_messages(
                    reply_token,
                    [
                        flex_card,
                        {
                            "type": "text",
                            "text": "ขอบคุณที่ร่วมแจ้งเหตุเพื่อความปลอดภัยใน มทร.กรุงเทพ ครับ 🙏✅ ระบบได้ปักหมุดลงแผนที่เรียบร้อยแล้ว",
                        },
                    ],
                    quick_items=qr_restart(),
                )
            except Exception as exc:
                print("[Supabase save error]:", exc)
                send_line_message(
                    reply_token,
                    f"บันทึกข้อมูลไม่สำเร็จ: {exc}\nกรุณาลองกดปักหมุดอีกครั้งครับ",
                    quick_items=qr_location(),
                )
            return

        if msg_type == "text":
            detail = (msg.get("text") or "").strip()
            if detail:
                sess["description"] = detail
                send_line_message(
                    reply_token,
                    f"บันทึกรายละเอียด \"{detail}\" แล้วครับ\nต่อไปกดปุ่ม \"📍 ปักหมุดตำแหน่ง\" ด้านล่างเพื่อส่งพิกัดและจบการแจ้งเหตุได้เลยครับ 👇",
                    quick_items=qr_location(),
                )
                return

        send_line_message(
            reply_token,
            "กรุณากดปุ่ม \"📍 ปักหมุดตำแหน่ง\" ด้านล่างเพื่อปักหมุดจุดเกิดเหตุครับ 👇",
            quick_items=qr_location(),
        )


@app.get("/")
def home():
    return "RMUTK SafeWalk Bot is running", 200


@app.get("/health")
def health():
    return jsonify({"status": "ok"}), 200


@app.post("/webhook")
@app.post("/webhook/line")
def webhook():
    signature = request.headers.get("X-Line-Signature", "")
    raw_body = request.get_data()

    if not verify_line_signature(raw_body, signature):
        print("[LINE signature invalid]")
        return jsonify({"error": "Invalid signature"}), 401

    payload = request.get_json(silent=True) or {}
    events = payload.get("events", [])
    print(f"[LINE webhook received] events={len(events)}")
    for event in events:
        try:
            process_event(event)
        except Exception as exc:
            print("[process_event error]:", exc)

    return jsonify({"status": "ok"}), 200


def push_line_messages(messages: list[dict], fallback_text: str | None = None) -> None:
    if not LINE_CHANNEL_ACCESS_TOKEN or not messages:
        print("[LINE push skipped]: missing LINE_CHANNEL_ACCESS_TOKEN or messages")
        return

    if LINE_ALERT_TO:
        url = "https://api.line.me/v2/bot/message/push"
        body = {"to": LINE_ALERT_TO, "messages": messages[:5]}
    else:
        url = "https://api.line.me/v2/bot/message/broadcast"
        body = {"messages": messages[:5]}

    try:
        resp = requests.post(
            url,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {LINE_CHANNEL_ACCESS_TOKEN}",
            },
            json=body,
            timeout=10,
        )
        print("[LINE alert send]:", resp.status_code, resp.text)
        if resp.status_code >= 400 and fallback_text:
            fb_body = (
                {"to": LINE_ALERT_TO, "messages": [{"type": "text", "text": fallback_text}]}
                if LINE_ALERT_TO
                else {"messages": [{"type": "text", "text": fallback_text}]}
            )
            requests.post(
                url,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {LINE_CHANNEL_ACCESS_TOKEN}",
                },
                json=fb_body,
                timeout=10,
            )
    except Exception as exc:
        print("[LINE alert send error]:", exc)


@app.post("/api/sensor-alert")
def sensor_alert():
    data = request.get_json(silent=True) or {}
    record = data.get("record") if isinstance(data.get("record"), dict) else data

    device_id = str(record.get("device_id") or "ESP32_SAFEWALK_01")
    raw_val = record.get("smoke_value", 0)
    try:
        val = float(raw_val)
    except (TypeError, ValueError):
        return jsonify({"status": "ignored", "reason": "invalid smoke_value"}), 200

    if val < 0 or val > ALERT_MAX_VALUE:
        return jsonify({"status": "ignored", "reason": "out_of_range_smoke_value", "value": val}), 200

    if val < ALERT_THRESHOLD:
        return jsonify({"status": "ok", "alert": False, "value": val}), 200

    now = time.time()
    prev = last_alert_sent_at.get(device_id, 0.0)
    if now - prev < ALERT_COOLDOWN_SEC:
        return jsonify({"status": "ok", "alert": False, "reason": "cooldown"}), 200

    last_alert_sent_at[device_id] = now
    lat = record.get("latitude", DEFAULT_LAT)
    lng = record.get("longitude", DEFAULT_LNG)
    updated_at = format_th_datetime(record.get("created_at"))

    alert_flex = build_smoke_alert_flex(
        device_id=device_id,
        val=val,
        lat=lat,
        lng=lng,
        updated_at=updated_at,
        map_url=WEB_APP_URL,
    )
    fallback_txt = (
        f"🚨 แจ้งเตือนตรวจพบควันเกินเกณฑ์!\n"
        f"• อุปกรณ์: {device_id}\n"
        f"• ค่าควัน: {val:g} (เกณฑ์ {ALERT_THRESHOLD:g})\n"
        f"• พิกัด: {lat}, {lng}\n"
        f"🗺️ ดูบนแผนที่: {WEB_APP_URL}"
    )
    push_line_messages([alert_flex], fallback_text=fallback_txt)
    return jsonify({"status": "ok", "alert": True}), 200


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port)