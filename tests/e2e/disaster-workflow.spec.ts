import { expect, test } from "@playwright/test";

test.describe("TN-DIN End-to-End Disaster Operations Workflow", () => {
  test("full Chennai flood assessment, map layers, UAV upload/detection, LangGraph risk assessment, review, and exports", async ({
    page,
  }) => {
    // 1. Open dashboard
    await page.goto("/dashboard");
    await expect(page.getByText("TN-DIN")).toBeVisible();

    // 2. Select Chennai & 3. Historical disaster event
    const districtSelect = page.getByLabel("District Filter");
    await districtSelect.selectOption("Chennai");
    await expect(
      page.getByRole("heading", {
        name: "Chennai Urban Floods — Cyclone Michaung Historical Reference",
      })
    ).toBeVisible();

    // 4. Open interactive map
    await page.getByRole("link", { name: "Geospatial Map" }).click();
    await expect(page).toHaveURL(/\/map/);
    await expect(page.locator('[data-testid="tamil-nadu-map-canvas"]:visible')).toBeVisible();
    await expect(page.locator('[data-testid="map-basemap-attribution"]:visible')).toContainText(
      "OpenFreeMap"
    );

    // 5. Activate satellite layer & 6. Review flood extent
    const satToggle = page.locator('button:visible:has-text("Satellite Footprint")');
    await satToggle.click();
    await expect(satToggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Velachery & Pallikaranai Marsh").locator("visible=true").first()).toBeVisible();

    // 7. Navigate to Events & UAV, upload drone image metadata, 8. Run detection provider
    await page.getByRole("link", { name: "Events & UAV" }).click();
    await expect(page).toHaveURL(/\/events/);

    // Create an in-memory tiny PNG buffer for the file upload test
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    await page.getByTestId("uav-file-input").setInputFiles({
      name: "chennai_test_uav.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBase64, "base64"),
    });

    await page.getByRole("button", { name: /Upload Metadata & Run Detection/i }).click();
    // 9. View detection details (DEMO labelled sample when OBJECT_DETECTION_URL unset)
    await expect(page.getByText(/WGS84:/).first()).toBeVisible({ timeout: 10000 });

    // 10. Evaluate 10m georeferencing accuracy
    await page
      .getByRole("button", { name: /Evaluate Sample Ground-Truth GCPs/i })
      .click();
    await expect(page.getByText("PASS (Sample GCP)")).toBeVisible();

    // 11. Generate risk assessment via LangGraph workflow & 12. View suggested response locations
    await page.getByRole("link", { name: "Operations" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByTestId("run-langgraph-btn").click();
    await expect(
      page.getByText(/HUMAN REVIEW GATE ACTIVE/i)
    ).toBeVisible();
    await expect(page.getByText(/Velachery & Pallikaranai Marsh/i).first()).toBeVisible({
      timeout: 15000,
    });

    // 13. Review alerts & human review recommendation gate
    await page.getByRole("link", { name: "Alerts & Review" }).click();
    await expect(page).toHaveURL(/\/incidents/);
    await expect(
      page.getByText(/Internal Dashboard Alerts \(Deduplicated\)/i)
    ).toBeVisible();
    await expect(
      page.getByText(/Human Review Gate — Emergency Response Recommendations/i)
    ).toBeVisible();
    await page.getByRole("button", { name: "Accept" }).first().click();

    // 14. Export GeoJSON & 15. Export CSV
    await page.getByRole("link", { name: "Reports & Export" }).click();
    await expect(page).toHaveURL(/\/reports/);

    const geojsonHref = await page
      .getByTestId("export-geojson-link")
      .getAttribute("href");
    const csvHref = await page
      .getByTestId("export-csv-link")
      .getAttribute("href");
    expect(geojsonHref).toContain("format=geojson");
    expect(csvHref).toContain("format=csv");

    const geoRes = await page.request.get(geojsonHref!);
    expect(geoRes.status()).toBe(200);
    const geoJsonBody = await geoRes.json();
    expect(geoJsonBody.type).toBe("FeatureCollection");
    expect(geoJsonBody.crs.properties.name).toContain("EPSG::4326");

    const csvRes = await page.request.get(csvHref!);
    expect(csvRes.status()).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain("record_type");

    // 16. Refresh the application & 17. Confirm event records persist
    await page.reload();
    await expect(
      page
        .getByText("Chennai Urban Floods — Cyclone Michaung Historical Reference")
        .locator("visible=true")
        .first()
    ).toBeVisible();
  });
});
