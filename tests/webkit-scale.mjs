// WinCairo reports CSS pixels after applying the Windows display scale.
export async function probeWebkitHostScale(browser) {
  const probeContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: false,
    deviceScaleFactor: 1,
  });
  try {
    const probePage = await probeContext.newPage();
    await probePage.setContent("<!doctype html><html><body></body></html>");
    const vvWidth = await probePage.evaluate(
      () => window.visualViewport?.width || window.innerWidth,
    );
    return vvWidth > 0 ? 390 / vvWidth : 1;
  } finally {
    await probeContext.close();
  }
}
