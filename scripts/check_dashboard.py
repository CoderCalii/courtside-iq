"""Read-only browser checks for the local desk with the 2026–27 audit season loaded.

Run from the repository root with Playwright for Python and Edge available.
Requires a running loopback app and the archived games used in the Phase 14 audit.
"""

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8000/"
PLAYER = "3064290"
CLIPPERS = "1610612746"


def check():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 1366, "height": 768})
        page.set_default_timeout(45000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route(
            "**/*",
            lambda route: (
                route.continue_()
                if route.request.url.startswith(BASE) and route.request.method == "GET"
                else route.abort()
            ),
        )
        page.goto(BASE + "#analytics")
        page.get_by_label("Season", exact=True).select_option("2027")
        page.locator(".explorer .tabs").get_by_text("Players").click()
        subject = page.get_by_label("Subject A", exact=True)
        subject.select_option(PLAYER + ":" + CLIPPERS)
        endpoint = f"players/{PLAYER}/scouting?season=2027&stage=regular&window=30&venue=all&team={CLIPPERS}"
        response = page.request.get(BASE + "api/v1/" + endpoint)
        assert response.ok
        expected = response.json()["overall"]
        assert expected["n"] > 0
        for share in (False, True):
            if share:
                page.locator(".views summary").click()
                page.get_by_text("Copy analysis link").click()
                link = page.get_by_label("Analysis link", exact=True).input_value()
                assert link.startswith(BASE + "#analytics?")
                page.goto(link)
            page.wait_for_selector(".metric-pair")
            assert subject.input_value() == PLAYER + ":" + CLIPPERS
            assert "LAC" in page.locator(".trend-key").inner_text()
            assert page.locator(".metric-pair b").first.inner_text() == format(
                expected["points"], ".1f"
            )
        page.keyboard.press("Control+k")
        page.locator(".palette input").fill("LA vs Boston")
        hits = page.locator(".hits").inner_text()
        assert (
            "LAC at BOS" in hits and "LAL at BOS" in hits and "ATL at BOS" not in hits
        )
        page.keyboard.press("Escape")
        page.goto(BASE + "#today")
        day = page.get_by_label("NBA date")
        day.fill("2026-12-25")
        page.get_by_text("Open game", exact=False).first.click()
        page.wait_for_selector(".arena")
        page.go_back()
        assert day.input_value() == "2026-12-25"
        page.set_viewport_size({"width": 390, "height": 900})
        for view, selector in [
            ("quarters", ".mobile-rank"),
            ("players", ".mobile-rank"),
            ("matches/401910188", ".lead-chart"),
        ]:
            page.goto(BASE + "#" + view)
            page.wait_for_selector(selector)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (
                view
            )
            if view == "quarters":
                page.get_by_label("Sort by").select_option("allowed")
                assert "Against" in page.locator(selector).first.inner_text()
        page.locator(".game-jump").get_by_text("Plays").click()
        page.wait_for_selector(".event-row")
        page.locator(".game-jump").get_by_text("Score").click()
        page.wait_for_selector(".lead-chart")
        highlight = page.locator(".momentum-strip button:enabled").first
        highlight.click()
        assert page.get_by_label("Game timeline").input_value() != "0"
        page.goto(BASE + "#matches")
        date = page.get_by_label("Game date")
        date.fill("2026-12-25")
        page.goto(BASE + "#overview")
        assert "25" in page.locator(".slate .date").inner_text()
        page.goto(BASE + "#matches")
        date.fill("2026-12-27")
        page.goto(BASE + "#overview")
        page.get_by_label("Rank teams by").select_option("defensive_rating")
        page.wait_for_selector(".rank-scroll tbody tr")
        assert "#1" in page.locator(".rank-scroll tbody td").first.inner_text()
        if page.locator(".brief-toggle").is_visible():
            assert page.locator(".desk-pair .scouting").count() == 0
            page.locator(".brief-toggle").click()
            page.wait_for_selector(".desk-pair .scouting")
            page.locator(".brief-toggle").click()
            assert page.locator(".desk-pair .scouting").count() == 0
        daily = page.locator(".daily")
        daily.get_by_role("button", name="Scoring leader").click()
        assert daily.locator(".daily-proof a").count() == 5
        daily.get_by_role("button", name="Biggest margin swing").click()
        assert daily.locator(".daily-proof a").count() == 10
        watch = daily.locator(".watch")
        watch.locator("details > summary").first.click()
        proof = watch.locator(".watch-proof").first
        proof.locator("summary").click()
        assert proof.locator("a").count() in {10, 20}
        assert proof.locator("a").first.get_attribute("href").startswith("#matches/")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_text("3 close finals", exact=False).click()
        assert page.locator(".slate .game").count() == 3
        page.locator(".dock a").last.click()
        page.wait_for_selector(".metric-pair")
        assert page.url.endswith("#analytics")
        page.set_viewport_size({"width": 1366, "height": 768})
        page.goto(link)
        page.get_by_label("Measure", exact=True).select_option("rebounds")
        page.get_by_label("History", exact=True).select_option("5")
        page.get_by_label("Venue", exact=True).select_option("away")
        page.reload()
        page.wait_for_selector(".metric-pair")
        assert page.get_by_label("Measure", exact=True).input_value() == "rebounds"
        page.locator(".subject").first.click()
        assert page.get_by_label("Venue", exact=True).input_value() == "away"
        assert page.get_by_label("Sample size", exact=True).input_value() == "5"
        page.goto(BASE + "#compare/1610612738/1610612737")
        page.wait_for_selector(".match-metrics")
        page.get_by_label("Sample size", exact=True).select_option("10")
        page.wait_for_selector(".match-streak a")
        page.wait_for_selector(".dna-grid article")
        assert page.locator(".dna-grid article").count() == 2
        watches = page.locator(".player-watch")
        assert watches.count() == 2
        watches.first.locator("select").select_option("boards")
        watches.first.locator(".player-recent summary").click()
        assert "OREB" in watches.first.locator(".player-lines a").first.inner_text()
        assert (
            watches.first.locator(".watch-name")
            .get_attribute("href")
            .startswith("#players/")
        )
        watches.first.locator(".player-recent summary").click()
        page.get_by_role("button", name="Per game", exact=True).click()
        page.get_by_role("button", name="W–L–T", exact=True).click()
        assert "Wins, losses, ties" in page.locator(".matchdesk").inner_text()
        panel = page.locator(".match-factors")
        panel.get_by_role("button", name="Similar games", exact=True).click()
        count = panel.locator(".situation-grid").inner_text()
        panel.get_by_text("Show 10 more games").click()
        assert panel.locator("a.similar-line").count() == 15
        assert panel.locator(".situation-grid").inner_text() == count
        panel.get_by_label("Days off", exact=True).select_option("home")
        panel.get_by_label("Back-to-back", exact=True).select_option("home")
        assert panel.locator("a.similar-line").count() == 0
        panel.get_by_text("Reset filters").click()
        assert panel.locator(".situation-grid").inner_text() == count
        page.get_by_label("Swap teams").click()
        page.wait_for_selector(".match-metrics")
        page.get_by_role("button", name="Home team, Atlanta Hawks").click()
        grid = page.get_by_role("dialog", name="Choose home team")
        assert grid.locator(".logo-grid button").count() == 30
        assert grid.get_by_role("button", name="Boston Celtics").is_disabled()
        grid.get_by_role("button", name="Miami Heat").click()
        page.get_by_role("button", name="Home team, Miami Heat").wait_for()
        selected = page.get_by_label("Upcoming games").select_option(index=1)[0]
        page.wait_for_url("**fixture=" + selected)
        page.wait_for_selector(".match-metrics")
        assert (
            page.locator(".matchdesk .panelhead a").first.get_attribute("href")
            == "#matches/" + selected
        )
        factors = page.locator(".match-factors")
        for width in (1366, 1024, 390, 360):
            page.set_viewport_size({"width": width, "height": 844})
            for tab in ("Shooting", "Form", "Schedule", "Players", "Similar games"):
                factors.get_by_role("button", name=tab, exact=True).click()
                if tab == "Players":
                    view = factors.locator(".personnel")
                    for mode in ("Scorers", "Starting fives", "Bench"):
                        view.get_by_role("button", name=mode, exact=True).click()
                        if mode == "Scorers":
                            assert view.locator("select").count() == 2
                        else:
                            view.locator(".unit-log summary").first.click()
                            assert (
                                view.locator(".unit-log[open] a")
                                .first.get_attribute("href")
                                .startswith("#matches/")
                            )
                        assert page.evaluate(
                            "document.documentElement.scrollWidth<=innerWidth"
                        )
                if tab == "Schedule":
                    assert "Days off before tip" in factors.inner_text()
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.get_by_label("Stage", exact=True).select_option("playoffs")
        page.get_by_text("Insufficient results for", exact=False).wait_for()
        page.get_by_label("Stage", exact=True).select_option("regular")
        page.goto(BASE + "#research")
        page.wait_for_selector(".ask-lead")
        assert "Back-to-back" in page.locator(".ask-tags").inner_text()
        page.locator(".ask-list button").nth(1).click()
        assert (
            page.locator(".ask-evidence a")
            .first.get_attribute("href")
            .startswith("#matches/")
        )
        page.get_by_text("Assist leaders", exact=True).click()
        page.wait_for_selector(".ask-list .player-name")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        field = page.get_by_label("Research question")
        question = field.input_value()
        page.get_by_text("☆ Save question", exact=True).click()
        page.goto(BASE + "#overview")
        desk = page.locator(".mydesk")
        desk.locator("summary").click()
        assert desk.locator('a[href^="#compare/"]').count() > 0
        desk.locator(".saved-question a").click()
        page.wait_for_selector(".ask-list .player-name")
        assert field.input_value() == question
        page.get_by_text("★ Saved", exact=True).click()
        field.fill("Who will win tonight?")
        field.press("Enter")
        page.get_by_text("Refine the question").wait_for()
        page.get_by_label("Alerts", exact=True).click()
        dialog = page.get_by_label("Alert center", exact=True)
        team = dialog.get_by_label("Follow Boston Celtics", exact=True)
        if not team.is_visible():
            dialog.get_by_text("Follow teams", exact=True).click()
        team.click()
        assert team.is_visible()
        dialog.get_by_text("Alert preferences", exact=True).click()
        dialog.get_by_label("Before tipoff", exact=True).select_option("15")
        assert dialog.evaluate("e=>e.scrollWidth<=e.clientWidth")
        page.keyboard.press("Escape")
        page.reload()
        page.get_by_label("Alerts", exact=True).click()
        assert dialog.get_by_label("Before tipoff", exact=True).input_value() == "15"
        page.keyboard.press("Escape")
        page.goto(BASE + "#lab/scores")
        replay = page.get_by_label("Replay game", exact=True)
        selected_game = replay.select_option(index=12)[0]
        page.locator(".replay-picker a").click()
        page.wait_for_selector(".arena-score")
        page.go_back()
        assert replay.input_value() == selected_game

        page.goto(
            BASE + "#compare/1610612738/1610612737?season=2027&stage=regular&window=10"
        )
        page.wait_for_selector(".match-metrics")
        latest = "JSON.parse(localStorage.getItem('desk9.personal.visits'))[0]"
        previous = page.evaluate(latest + ".count")
        for size in ("20", "30", "5"):
            page.get_by_label("Sample size", exact=True).select_option(size)
            page.wait_for_url("**window=" + size)
            page.wait_for_selector(".match-metrics")
        page.wait_for_function(latest + ".size === 5")
        assert page.evaluate(latest + ".count") == previous
        page.set_viewport_size({"width": 360, "height": 800})
        page.wait_for_selector(".dna-grid")
        for label, title in [
            ("DNA", "Matchup DNA"),
            ("Form", "Recent form"),
            ("History", "Head-to-head"),
        ]:
            page.locator(".match-jumps").get_by_text(label, exact=True).click()
            assert page.evaluate("document.activeElement.textContent.trim()") == title
        page.goto(BASE + "#overview")
        page.locator(".overview-jumps").get_by_text("Rankings", exact=False).click()
        page.wait_for_selector(".rank-scroll tbody tr")
        assert "recorded" in page.locator(".capture-link").inner_text()
        sample = page.get_by_label("Ranking sample")
        metric = page.get_by_label("Rank teams by")
        metric.select_option("defensive_rating")
        for size in ("5", "20", "0", "10"):
            sample.select_option(size)
            expected = "100" if size == "0" else size
            row = page.locator(
                f'.rank-scroll tbody a[href*="window={expected}&"]'
            ).first
            row.wait_for()
            assert page.locator(".rank-scroll").evaluate(
                "e=>e.scrollWidth<=e.clientWidth+1"
            )
            row.click()
            assert (
                page.get_by_label("Sample size", exact=True).input_value() == expected
            )
            assert page.get_by_label("Venue", exact=True).input_value() == "all"
            page.go_back()
            assert sample.input_value() == size
            assert metric.input_value() == "defensive_rating"
        page.get_by_label("Radar category").select_option("All findings")
        link = page.locator('.radar-link[href^="#players/"]').first
        link.wait_for()
        team = link.get_attribute("href").split(":")[1].split("?")[0]
        page.get_by_label("Radar team").select_option(team)
        link.click()
        page.wait_for_selector(".player-trends")
        page.go_back()
        assert page.get_by_label("Radar category").input_value() == "All findings"
        assert page.get_by_label("Radar team").input_value() == team
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    check()
    print("Dashboard checks passed.")
