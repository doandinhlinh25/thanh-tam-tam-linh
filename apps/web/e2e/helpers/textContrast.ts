import type { Page } from "@playwright/test";

/** Measures opaque normal-size text, including placeholders, against its first painted ancestor. */
export async function measureNormalTextContrast(page: Page, selectors: string[]) {
  return page.evaluate(selectors => selectors.flatMap(selector => {
    const pseudo = selector.endsWith("::placeholder") ? "::placeholder" : null;
    const target = pseudo ? selector.slice(0, -pseudo.length) : selector;
    return Array.from(document.querySelectorAll(target)).filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0).map(element => {
    const parse = (value: string) => {
      const channels = value.match(/[\d.]+/g)?.map(Number);
      if (!/^rgba?\(/.test(value) || !channels || channels.length < 3) throw new Error("Unsupported rendered color");
      return { rgb: channels.slice(0, 3), alpha: channels[3] ?? 1 };
    };
    const style = getComputedStyle(element, pseudo), foreground = parse(style.color);
    if (foreground.alpha !== 1 || parseFloat(style.fontSize) >= 24) throw new Error("Expected opaque normal-size metadata");
    let ancestor: Element | null = element, background: number[] | undefined;
    while (ancestor) {
      const value = parse(getComputedStyle(ancestor).backgroundColor);
      if (value.alpha > 0) {
        if (value.alpha !== 1) throw new Error("Expected opaque ancestor background");
        background = value.rgb; break;
      }
      ancestor = ancestor.parentElement;
    }
    if (!background) throw new Error("No painted background found");
    const luminance = (rgb: number[]) => rgb.map(x => x / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
    const a = luminance(foreground.rgb), b = luminance(background);
    return { selector, text: pseudo ? element.getAttribute("placeholder") : element.textContent?.trim(), color: style.color, background, fontSize: style.fontSize, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
    });
  }), selectors);
}
