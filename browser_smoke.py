import subprocess,sys,time
from pathlib import Path
import httpx
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parent
port=8879
server=subprocess.Popen([sys.executable,"-m","http.server",str(port),"--bind","127.0.0.1","--directory",str(root/"site")],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(100):
        try:
            if httpx.get(f"http://127.0.0.1:{port}/").status_code==200:break
        except httpx.HTTPError:time.sleep(.1)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",headless=True)
        page=browser.new_page(viewport={"width":1440,"height":900})
        errors=[];page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto(f"http://127.0.0.1:{port}/")
        page.locator(".result-table").wait_for()
        assert page.locator(".result-table tbody tr").count()==12
        assert "idx_orders_status" in page.locator("#plan-content").inner_text()
        page.get_by_role("button",name="Run benchmark").click()
        assert "2,400 scanned" in page.locator("#benchmark-result").inner_text()
        assert "300 scanned" in page.locator("#benchmark-result").inner_text()
        (root/"docs").mkdir(exist_ok=True)
        page.screenshot(path=str(root/"docs"/"workbench.png"),full_page=True)
        def run(sql):
            page.locator("#sql").fill(sql)
            page.get_by_role("button",name="Run SQL").click()
        run("CREATE TABLE notes(id INTEGER PRIMARY KEY, body TEXT NOT NULL); INSERT INTO notes VALUES(1,'Hello'); SELECT * FROM notes;")
        assert "Hello" in page.locator(".result-table").inner_text()
        run("BEGIN; UPDATE notes SET body='Changed' WHERE id=1; SELECT * FROM notes;")
        assert "Changed" in page.locator(".result-table").inner_text()
        assert "Transaction open" in page.locator("#transaction-state").inner_text()
        run("ROLLBACK; SELECT * FROM notes;")
        assert "Hello" in page.locator(".result-table").inner_text()
        run("SELECT * FROM notes WHERE id=1")
        assert "Hash index lookup" in page.locator("#plan-content").inner_text()
        with page.expect_download() as download:
            page.get_by_role("button",name="Export CSV").click()
        assert download.value.suggested_filename=="querylite-results.csv"
        with page.expect_download() as download:
            page.get_by_role("button",name="Export database").click()
        snapshot=Path(download.value.path()).read_bytes()
        run("DROP TABLE notes;")
        page.once("dialog",lambda dialog:dialog.accept())
        page.locator("#db-file").set_input_files({"name":"backup.json","mimeType":"application/json","buffer":snapshot})
        page.get_by_text("Database imported.").wait_for()
        page.reload()
        run("SELECT * FROM notes WHERE id=1")
        assert "Hello" in page.locator(".result-table").inner_text()
        page.get_by_role("button",name="Explain",exact=True).click()
        assert "Plan inspected" in page.locator("#result-summary").inner_text()
        page.get_by_role("button",name="Schema",exact=True).click()
        assert not page.locator(".sidebar").is_visible()
        page.get_by_role("button",name="Schema",exact=True).click()
        page.get_by_role("button",name="Plan",exact=True).click()
        assert not page.locator(".plan-panel").is_visible()
        page.get_by_role("button",name="Plan",exact=True).click()
        page.locator("#editor-size").fill("60")
        assert page.locator(".workspace").evaluate("el => el.style.getPropertyValue(\"--editor-height\")") == "60%"
        page.set_viewport_size({"width":390,"height":844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        assert not errors,errors
        print("Browser verified actual indexed query, benchmark, table creation, transaction rollback, CSV and snapshot exports, restore, persistence, explain and mobile layout.")
        browser.close()
finally:
    server.terminate();server.wait(timeout=10)
