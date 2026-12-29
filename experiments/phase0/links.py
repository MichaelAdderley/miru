"""Product link -> title, options, sizes and photo addresses.

Real stores go through Shopify's official Catalog lookup, so no store page is scraped.
Its rules: show results to shoppers only, no test copies of merchant photos, no re-hosting.
Test links use mock.shop, Shopify's public sample stores.
"""
import json, re, sys, urllib.request
from urllib.parse import urlsplit

CATALOG = "https://catalog.shopify.com/api/ucp/mcp"
# Shopify's documentation profile. The app needs its own before launch.
PROFILE = "https://shopify.dev/ucp/agent-profiles/examples/2026-08-25/valid-with-capabilities.json"
SAMPLE_QUERY = """query($h:String!){product(handle:$h){title vendor options{name values}
 images(first:10){nodes{url altText width height}}
 variants(first:100){nodes{selectedOptions{name value} image{url} price{amount currencyCode}}}}}"""


class LinkError(ValueError):
    pass


def _post(url, body):
    req = urllib.request.Request(url, json.dumps(body).encode(), {
        "content-type": "application/json", "accept": "application/json, text/event-stream", "user-agent": "curl/8"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.load(r)


def fetch(link):
    parts = urlsplit(link.strip())
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or not host:
        raise LinkError("not an https link")
    sample = re.fullmatch(r"([a-z0-9-]+)(\.liquid)?\.mock\.shop", host)
    return _sample(sample[1], parts.path) if sample else _catalog(link)


def _sample(shop, path):
    handle = re.search(r"/products/([\w-]+)", path)
    if not handle:
        raise LinkError("not a product link")
    p = _post(f"https://{shop}.mock.shop/api", {"query": SAMPLE_QUERY, "variables": {"h": handle[1]}})["data"]["product"]
    if not p:
        raise LinkError("product not found")
    by_color = {}
    for v in p["variants"]["nodes"]:
        for o in v["selectedOptions"]:
            if o["name"].lower() in ("color", "colour") and v["image"]:
                by_color.setdefault(o["value"], v["image"]["url"])
    price = p["variants"]["nodes"][0]["price"]
    return dict(source="sample store", title=p["title"], seller=p["vendor"], price=f"{price['amount']} {price['currencyCode']}",
                options={o["name"]: o["values"] for o in p["options"]}, color_photos=by_color,
                photos=[dict(url=i["url"], alt=i["altText"] or "") for i in p["images"]["nodes"]])


def _tool(name, catalog):
    args = {"meta": {"ucp-agent": {"profile": PROFILE}}, "catalog": {**catalog, "context": {"address_country": "US"}}}
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}
    return _post(CATALOG, body).get("result", {}).get("structuredContent", {})


def _catalog(link):
    found = _tool("lookup_catalog", {"ids": [link]}).get("products", [])
    if not found:
        raise LinkError("this store is not in Shopify's catalog: use a photo instead")
    # Lookup returns one photo; the full record has the rest.
    full = _tool("get_product", {"id": found[0]["id"]}).get("product")
    if full and full.get("variants"):
        found = [full]
    p, v = found[0], found[0]["variants"][0]
    media = {m["url"]: m.get("alt_text") or "" for x in (p, *p["variants"]) for m in x.get("media", []) if m.get("type") == "image"}
    colors = {x["label"]: x["swatch"]["image_url"] for o in p.get("options", []) if o["name"].lower() in ("color", "colour")
              for x in o["values"] if (x.get("swatch") or {}).get("image_url")}
    return dict(source="Shopify Catalog", title=p["title"], seller=(v.get("seller") or {}).get("name"),
                price=f"{v['price']['amount'] / 100} {v['price']['currency']}",
                options={o["name"]: [x["label"] for x in o["values"]] for o in p.get("options", [])}, color_photos=colors,
                photos=[dict(url=u, alt=a) for u, a in media.items()])


if __name__ == "__main__":
    for link in sys.argv[1:]:
        try:
            print(json.dumps(fetch(link), indent=1))
        except LinkError as e:
            print(link, "->", e)
