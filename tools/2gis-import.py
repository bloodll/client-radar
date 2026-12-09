#!/usr/bin/env python3
"""Optional official 2GIS API reader. Key stays in local environment."""
import argparse
import datetime
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ENDPOINT = "https://catalog.api.2gis.com/3.0/items"
SOCIAL = {
    "tg": {"t.me", "telegram.me", "telegram.dog"},
    "wa": {"wa.me", "api.whatsapp.com", "web.whatsapp.com", "whatsapp.com"},
    "vk": {"vk.com", "m.vk.com", "vk.ru", "vkontakte.ru"},
}
LANDING = (
    "clients.site", "yclients.com", "dikidi.net", "dikidi.ru", "2gis.ru",
    "2gis.com", "2gis.biz", "yandex.ru", "yandex.com", "ya.ru", "taplink.cc", "taplink.at",
    "taplink.ru", "linktr.ee", "instagram.com", "facebook.com", "ok.ru",
    "avito.ru", "zoon.ru", "profi.ru", "tiktok.com", "youtube.com", "rubitime.ru",
)
DATE = datetime.date.today().isoformat()


def parse_link(raw, allow_bare=False):
    if not isinstance(raw, str):
        return None
    raw = raw.strip()
    if allow_bare and re.fullmatch(r"[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:/[^\s]*)?", raw, flags=re.I):
        raw = "https://" + raw
    if not re.match(r"^https?://", raw, flags=re.I) or re.search(r"\s|\\", raw):
        return None
    try:
        u = urllib.parse.urlsplit(raw)
        host = u.hostname or ""
        if u.username or u.password or "." not in host:
            return None
        return raw, host.removeprefix("www.").lower()
    except ValueError:
        return None


def branch_id(raw):
    # The OpenAPI ID allows a provider suffix; public 2GIS URLs use the ID before it.
    if not isinstance(raw, (str, int)) or isinstance(raw, bool):
        return ""
    m = re.fullmatch(r"([1-9][0-9]{0,29})(?:_[A-Za-z0-9-]+)?", str(raw))
    return m[1] if m else ""


def explicit_contact(kind, raw):
    if not isinstance(raw, str):
        return None
    raw = raw.strip()
    if kind == "telegram":
        val = raw.removeprefix("@")
        if re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{3,31}", val) and val.lower() not in {"share", "joinchat", "login", "proxy", "addstickers", "settings", "contact"}:
            return "tg", "https://t.me/" + val.lower()
    if kind == "vkontakte":
        val = raw.removeprefix("@")
        if re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{2,63}", val) and val.lower() not in {"share", "feed", "login", "groups", "settings", "search", "im", "market", "wall"}:
            return "vk", "https://vk.com/" + val.lower()
    if kind == "whatsapp" and re.fullmatch(r"\+?[0-9 ()-]+", raw):
        num = re.sub(r"\D", "", raw)
        if not raw.startswith("+") and re.fullmatch(r"8[0-9]{10}", num):
            num = "7" + num[1:]
        if not raw.startswith("+") and re.fullmatch(r"9[0-9]{9}", num):
            num = "7" + num
        if re.fullmatch(r"7[0-9]{10}", num) or raw.startswith("+") and re.fullmatch(r"[1-689][0-9]{7,14}", num):
            return "wa", "https://wa.me/" + num
    return None


def read_branch(item, city_alias=None):
    if not isinstance(item, dict):
        return None
    ident = branch_id(item.get("id"))
    if item.get("type") != "branch" or not ident:
        return None
    if city_alias and item.get("city_alias") != city_alias:
        return None
    flags = item.get("flags")
    dates = item.get("dates")
    status = str(item.get("status", "")).lower()
    if ((isinstance(flags, dict) and (flags.get("temporary_closed") or flags.get("temporary_closed_parameters")))
        or item.get("is_deleted") is True
        or (isinstance(dates, dict) and dates.get("deleted_at"))
        or status in {"closed", "permanently_closed", "temporarily_closed", "deleted"}):
        return {"siteStatus": "closed"}
    address = item.get("full_address_name") or item.get("address_name")
    name = item.get("name")
    if not isinstance(address, str) or not address.strip() or not isinstance(name, str) or not name.strip():
        return None
    contact_lists = item.get("contact_groups")
    if not isinstance(contact_lists, list):
        return None
    contacts = {k: [] for k in SOCIAL}
    websites = []
    uncertain_website = False
    for group in contact_lists:
        if not isinstance(group, dict) or not isinstance(group.get("contacts"), list):
            continue
        for c in group["contacts"]:
            if not isinstance(c, dict):
                continue
            kind = str(c.get("type", "")).lower()
            if kind in {"phone", "email", "fax"}:
                continue
            site_type = kind in {"website", "web", "site"}
            saw_website_link = False
            for key in ("url", "value"):
                parsed = parse_link(c.get(key), allow_bare=site_type or kind in {"telegram", "whatsapp", "vkontakte"})
                if not parsed:
                    pair = explicit_contact(kind, c.get(key))
                    if pair and pair[1] not in contacts[pair[0]]:
                        contacts[pair[0]].append(pair[1])
                    continue
                link, host = parsed
                channel = next((k for k, hosts in SOCIAL.items() if host in hosts), None)
                if channel:
                    saw_website_link = True
                    link = re.sub(r"^http://", "https://", link, flags=re.I)
                    if link not in contacts[channel]:
                        contacts[channel].append(link)
                elif site_type and host not in {"link.2gis.ru", "go.2gis.ru"}:
                    saw_website_link = True
                    if not any(host == x or host.endswith("." + x) for x in LANDING):
                        websites.append(link)
            if site_type and not saw_website_link:
                uncertain_website = True
    site_status = "has-site" if websites else "unverified-site" if uncertain_website else "not-listed"
    if not any(contacts.values()) and site_status == "not-listed":
        return None
    brand = item.get("brand")
    return {
        "name": name, "address": address, "sourceUrl": "https://2gis.ru/firm/" + ident,
        "contacts": contacts, "siteStatus": site_status, "checkedAt": DATE,
        "chain": isinstance(brand, dict) and isinstance(brand.get("branch_count"), (int, float)) and brand["branch_count"] > 1,
        **({"website": websites[0]} if websites else {}),
    }


def lookup(args, key):
    rows, seen = [], set()
    checked, pages_read = 0, 0
    contact_access_observed = False
    for page in range(1, args.pages + 1):
        params = {
            "key": key, "q": args.niche, "type": "branch", "city_id": args.city_id,
            "region_id": args.region_id, "page_size": "20", "page": page,
            "locale": "ru_RU",
            "fields": "items.contact_groups,items.brand,items.flags,items.is_deleted,items.dates.deleted_at,items.full_address_name",
        }
        if args.rubric_id:
            params["rubric_id"] = args.rubric_id
        if args.only_no_site_in_catalog:
            params["has_site"] = "false"
        try:
            url = ENDPOINT + "?" + urllib.parse.urlencode(params)
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept": "application/json"}), timeout=18) as res:
                payload = json.load(res)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"2ГИС вернул HTTP {e.code}. Проверь ключ, регион и разрешение на контакты.") from None
        except (urllib.error.URLError, TimeoutError, ValueError):
            raise RuntimeError("2ГИС недоступен или вернул неверный формат.") from None
        if not isinstance(payload, dict) or payload.get("meta", {}).get("code") != 200:
            raise RuntimeError("API не принял запрос. Проверь параметры и контактный доступ ключа.")
        result = payload.get("result") or {}
        items = result.get("items") or []
        if not isinstance(items, list):
            raise RuntimeError("Неожиданный формат выдачи 2ГИС.")
        pages_read += 1
        for item in items:
            if not isinstance(item, dict):
                continue
            ident = branch_id(item.get("id"))
            if not ident or ident in seen:
                continue
            seen.add(ident)
            checked += 1
            if isinstance(item.get("contact_groups"), list):
                contact_access_observed = True
            r = read_branch(item)
            if r:
                rows.append(r)
        if len(items) < 20 or isinstance(result.get("total"), int) and page * 20 >= result["total"]:
            break
        if page < args.pages:
            time.sleep(.45)
    if checked and not contact_access_observed:
        raise RuntimeError("В выдаче нет contact_groups. У ключа не подтверждён доступ к контактам; файл не создан.")
    return rows, checked, pages_read


def main():
    p = argparse.ArgumentParser(description="Собрать карточки из официального каталога 2ГИС для локального импорта в Клиент-радар.")
    p.add_argument("--region-id", required=True, help="ID региона из 2ГИС")
    p.add_argument("--city-id", required=True, help="ID города из 2ГИС")
    p.add_argument("--city", required=True)
    p.add_argument("--rubric-id", help="Необязательный ID категории этого региона")
    p.add_argument("--only-no-site-in-catalog", action="store_true", help="Фильтр has_site=false: 2ГИС может также скрыть карточки со страницей записи")
    p.add_argument("--niche", required=True, help="Точное название ниши в Радаре")
    p.add_argument("--pages", type=int, choices=range(1, 6), default=2)
    p.add_argument("--output", type=Path, default=Path("2gis-leads.json"))
    p.add_argument("--licensed-export", action="store_true", help="Подтверждаю, что мой договор разрешает сохранять данные для этой цели")
    args = p.parse_args()
    key = os.environ.get("RADAR_2GIS_KEY", "").strip()
    if not args.licensed_export or not key or not args.region_id.isdigit() or not args.city_id.isdigit() or (args.rubric_id and not args.rubric_id.isdigit()):
        p.error("Нужны RADAR_2GIS_KEY, числовые ID и разрешённое договором сохранение данных.")
    if args.output.exists():
        p.error("Файл уже существует. Выбери другое имя.")
    try:
        all_rows, checked, pages = lookup(args, key)
        rows = [r for r in all_rows if r["siteStatus"] == "not-listed"]
        closed = sum(r["siteStatus"] == "closed" for r in all_rows)
        site = sum(r["siteStatus"] in {"has-site", "unverified-site"} for r in all_rows)
        print(f"Исключено: с сайтом или неразобранной ссылкой — {site}, не работают — {closed}.")
        if not rows:
            print(f"Проверено {checked} карточек ({pages} стр.); подходящих с опубликованными мессенджерами не найдено. Файл не создан.")
            return 0
        data = {"format": "radar-public-leads-v1", "source": "2GIS Places API", "city": args.city.strip(),
                "niche": args.niche.strip(), "rows": rows}
        with args.output.open("x", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        print(f"Проверено {checked} карточек ({pages} стр.), сохранено {len(rows)} кандидатов. Свой сайт не подтверждён.")
        return 0
    except (RuntimeError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
