export const backArrow = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="m10 5-7 7 7 7M3 12h18"/>
</svg>`;

export function menuNavigationMarkup(): string {
  return `<nav class="menu-navigation" aria-label="Return navigation">
    <button class="back-to-menu back-btn" type="button">
      ${backArrow}
      <span>Main menu</span>
    </button>
  </nav>`;
}
