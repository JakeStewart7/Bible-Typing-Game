import { RECALL_VISIBILITY_PRESETS } from '../memory/domain/visibility.ts';
import { backArrow } from './menu-navigation.ts';

export function practiceWorkspaceMarkup(developerControls: string): string {
  return `
    <div class="practice-workspace">
      <section id="passage-picker" class="passage-picker is-hidden" role="dialog" aria-modal="true" aria-labelledby="passage-picker-title">
        <div class="passage-picker-dialog">
          <header class="passage-picker-heading">
            <div><h3 id="passage-picker-title">Choose a passage</h3></div>
            <button id="close-passage-picker" class="ghost-btn" type="button">Close</button>
          </header>
          <div class="picker-translation"><label for="translation">Translation</label><select id="translation">
            <option value="kjv">KJV · King James Version</option>
            <option value="asv">ASV · American Standard Version</option>
          </select></div>
          <select id="book" class="is-hidden" aria-hidden="true"></select>
          <select id="chapter" class="is-hidden" aria-hidden="true"></select>
          <select id="start-verse" class="is-hidden" aria-hidden="true"></select>
          <select id="end-verse" class="is-hidden" aria-hidden="true"></select>
          <section class="picker-section"><div class="picker-section-heading"><h4>Book</h4><span id="picker-book-label"></span></div><div id="picker-book-grid" class="picker-book-grid"></div></section>
          <section class="picker-section"><div class="picker-section-heading"><h4>Chapter</h4><span id="picker-chapter-label"></span></div><div id="picker-chapter-grid" class="picker-chapter-grid"></div></section>
          <section class="picker-section"><div class="picker-section-heading"><h4>Verses</h4><span id="picker-range-label"></span></div><div id="picker-verse-grid" class="picker-verse-grid"></div></section>
          <div class="picker-actions">
            <div id="status" class="status" role="status"></div>
            <button id="load-passage" class="primary-btn" title="Pick a book, chapter, and verse range, then open the reader.">Open chapter reader</button>
          </div>
          <div id="practice-library" class="memory-library is-hidden">
            <section><h4>Practice favorites</h4><div id="practice-favorites" class="memory-passage-list"></div></section>
            <section><h4>Recall favorites</h4><div id="memory-favorites" class="memory-passage-list"></div></section>
            <section><h4>Recently practiced</h4><div id="practice-recent" class="memory-passage-list"></div></section>
          </div>
          <section id="playlist-library" class="playlist-library">
            <div class="playlist-title">
              <div><h4 title="Practice saved passages in order." tabindex="0">Recall playlists</h4></div>
              <form id="playlist-create-form">
                <label class="sr-only" for="playlist-name">New playlist name</label>
                <input id="playlist-name" maxlength="80" placeholder="New playlist name" required>
                <button class="secondary-btn" type="submit">Create</button>
              </form>
            </div>
            <div id="playlist-status" class="status" role="status"></div>
            <div id="playlist-list" class="playlist-list"></div>
          </section>
        </div>
      </section>

      <section class="play-area">
        <section id="defense-game" class="defense-game is-hidden">
          <div class="defense-topbar">
            <div class="resource"><span>✦</span><div><strong id="faith-count">0</strong><small>Faith</small></div></div>
            <div class="resource"><span>⌂</span><div><strong id="fortress-health">100</strong><small>Fortress</small></div></div>
            <div class="resource"><span>⚔</span><div><strong id="wave-count">1</strong><small>Wave</small></div></div>
            <div class="resource"><span>✓</span><div><strong id="defeated-count">0</strong><small>Defeated</small></div></div>
          </div>
          <div class="battlefield" role="region" aria-label="Arcade battlefield" title="Type correctly to send light across the field." tabindex="0">
            <div class="sky-decoration">✦　·　✧　　　·　✦</div>
            <div class="shadow-gate">⚑</div>
            <div id="battle-path" class="battle-path"></div>
            <div class="fortress" title="Your fortress"><span>♜</span><i></i></div>
            <div id="battle-message" class="battle-message"></div>
          </div>
          <div class="upgrade-dock">
            <button data-upgrade="power" title="Word Power increases volley damage."><span>»</span><div><strong>Word Power</strong><small><b data-cost="power">35</b> faith</small></div><i data-level="power">Lv 0</i></button>
            <button data-upgrade="ward" title="Stone Ward reduces fortress damage."><span>◇</span><div><strong>Stone Ward</strong><small><b data-cost="ward">45</b> faith</small></div><i data-level="ward">Lv 0</i></button>
            <button data-upgrade="slow" title="Still Waters slows approaching foes."><span>❄</span><div><strong>Still Waters</strong><small><b data-cost="slow">55</b> faith</small></div><i data-level="slow">Lv 0</i></button>
          </div>
        </section>
        <div id="hud" class="hud"></div>
        <dl id="journey-advanced-stats" class="journey-advanced-stats is-hidden" aria-label="Journey typing performance">
          <div title="Words per minute. Only the first second of each break counts.">
            <dt>WPM <span id="journey-wpm-paused" hidden title="WPM is paused. Type to resume."><svg width="1em" height="1em" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2 1h3v10H2zM7 1h3v10H7z"/></svg><span class="sr-only">paused</span></span></dt>
            <dd>0</dd>
          </div>
          <div title="How often you get it right the first time."><dt>Accuracy</dt><dd>100%</dd></div>
          <div title="Includes mistakes. Fixing a character doesn’t count it twice."><dt>Characters Typed</dt><dd>0</dd></div>
          <div title="Characters you missed, even if you fixed them."><dt>Mistakes</dt><dd>0</dd></div>
          <div title="How far you’ve gotten in this passage."><dt>Complete</dt><dd>0%</dd></div>
        </dl>
        <div id="challenge-banner" class="challenge-banner is-hidden"></div>
        <article id="typing-card" class="typing-card card">
          <div class="passage-heading">
            <div class="passage-heading-copy"><small>NOW TYPING</small><div><h3 id="passage-title">John 3:16</h3></div></div>
            <button id="journey-chapters" class="back-btn" type="button">${backArrow}<span>Chapters</span></button>
            <div class="reader-tools">
              <fieldset class="text-visibility">
                <legend>Memory mode</legend>
                <div>
                  ${RECALL_VISIBILITY_PRESETS.map(({ visiblePercent, label }) =>
                    `<button type="button" data-text-visibility="${visiblePercent}" aria-label="${label} (${visiblePercent}% text visible)" title="${label} (${visiblePercent}% text visible)" aria-pressed="${visiblePercent === 100}">${visiblePercent}%</button>`).join('')}
                </div>
              </fieldset>
              <button id="focus-button" class="ghost-btn">Focus mode</button>
            </div>
          </div>
          <div class="progress-track"><div id="progress-fill"></div></div>
          <div id="ready-indicator" class="ready-indicator" role="status" aria-live="polite">
            <span aria-hidden="true">✦</span><strong>Ready to type</strong>
          </div>
          <div id="text" class="text-display" tabindex="0">
            <div id="chapter-reader" class="chapter-reader" role="region" aria-label="Chapter reader; highlighted verses are typeable"></div>
          </div>
          <div class="typed-area">
            <button id="journey-fix" type="button" class="is-hidden" aria-live="polite"></button>
            <div id="typed-bar" class="typed-bar" aria-hidden="true"></div>
            <div id="recall-prompt" class="recall-prompt is-hidden" role="status"><kbd>Ctrl + H</kbd></div>
            <input id="input" class="typing-input" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Type the passage here">
          </div>
          <div class="typing-footer">
            <button id="choose-passage" class="passage-select-button" type="button">Choose passage</button>
            <div>
              <button id="favorite-passage" class="text-btn is-hidden" type="button" aria-pressed="false">☆ Favorite</button>
              <button id="restart" class="text-btn">↻ Restart</button>
            </div>
          </div>
          ${developerControls}
        </article>
      </section>
      <select id="game-mode" class="is-hidden" aria-hidden="true">
        <option value="practice">Practice — relaxed</option>
        <option value="memory">Practice — text recall</option>
        <option value="defense">Arcade — repel the shadows</option>
      </select>
    </div>`;
}
