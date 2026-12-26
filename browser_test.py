"""Chromium end-to-end checks; optional QA-only Python Playwright dependency."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent
def run(browser, size, screenshot=None):
    page=browser.new_page(viewport=size,accept_downloads=True)
    external=[]; errors=[]
    page.on("request", lambda r: external.append(r.url) if r.url.startswith(("http:","https:","ws:","wss:")) else None)
    page.on("pageerror", lambda e:errors.append(str(e)))
    page.goto((ROOT/"index.html").as_uri())
    page.get_by_role("button",name="Load synthetic demo").click()
    assert "Comparison complete · 3" in page.locator("#status").inner_text()
    assert page.locator(".metric b").all_text_contents()==["1","1","4","3"]
    assert page.locator("#rows article").count()==6
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("#review").select_option("yes")
    assert page.locator("#rows article").count()==3
    page.locator("#search").fill("demo-util")
    assert page.locator("#rows article").count()==1
    page.locator("#rows summary").click()
    assert "same version, different source" in page.locator("#rows article").inner_text()
    with page.expect_download() as downloaded:
        page.get_by_role("button",name="Export JSON").click()
    result=json.loads(Path(downloaded.value.path()).read_text())
    assert result["counts"]["review"]==3
    assert "example.invalid" not in json.dumps(result)
    page.get_by_role("button",name="Clear",exact=True).click()
    assert page.locator("#results").is_hidden()
    assert page.get_by_role("button",name="Export JSON").is_disabled()
    page.locator("#baseline").set_input_files(str(ROOT/"baseline.json"))
    page.locator("#candidate").set_input_files(str(ROOT/"candidate.json"))
    page.get_by_role("button",name="Compare files").click()
    expect(page.locator('#status')).to_contain_text('Comparison complete')
    assert page.locator("#rows article").count()==6
    page.locator("#candidate").set_input_files({"name":"bad.json","mimeType":"application/json","buffer":b'{"broken":'})
    page.get_by_role("button",name="Compare files").click()
    expect(page.locator('#status')).to_contain_text('Invalid JSON')
    assert page.locator("#results").is_hidden()
    assert page.get_by_role("button",name="Export JSON").is_disabled()
    page.get_by_role("button",name="Load synthetic demo").click()
    assert page.locator("#rows article").count()==6
    if screenshot:
        page.screenshot(path=str(ROOT/screenshot),full_page=True)
    assert not external,external
    assert not errors,errors
    page.close()
    print(f"PASS {size['width']}×{size['height']} — demo, filters, details, JSON download, reset, local import, malformed input, privacy/no HTTP requests, no horizontal overflow.")
with sync_playwright() as p:
    path=os.environ.get("CHROMIUM_PATH")
    browser=p.chromium.launch(executable_path=path,args=["--no-sandbox"] if path else [])
    print("Chromium",browser.version)
    run(browser,{"width":1366,"height":1080},"dashboard.png")
    run(browser,{"width":390,"height":844})
    browser.close()
