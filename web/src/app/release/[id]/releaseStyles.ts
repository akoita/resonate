import css from "styled-jsx/css";

/**
 * The Release page's styles. Every component of the page renders them, because
 * they only reach the elements of a component that does; the browser gets them once.
 */
export const releaseStyles = css`
        .release-details-container {
          max-width: 1400px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 48px;
          padding: 40px 60px 120px;
        }

        .release-header {
          display: flex;
          /* Beside the sidebar and the Session Dock the page column can be
             narrow: the details then move under the artwork instead of
             squeezing the title to a word per line. */
          flex-wrap: wrap;
          gap: clamp(28px, 3vw, 52px);
          /* center (not flex-end) so a long, multi-line title doesn't
             strand the artwork at the bottom and look unbalanced. */
          align-items: center;
        }

        .header-artwork-container {
          width: clamp(248px, 22vw, 320px);
          height: clamp(248px, 22vw, 320px);
          flex-shrink: 0;
          border-radius: 20px;
          overflow: hidden;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
          border: 1px solid rgba(255, 255, 255, 0.1);
        }

        .header-artwork {
          width: 100%;
          height: 100%;
          object-fit: cover;
          transition: opacity 0.3s ease;
        }

        .header-artwork-container.editable {
          cursor: pointer;
          position: relative;
        }

        .edit-artwork-overlay {
          position: absolute;
          inset: 0;
          background: rgba(0, 0, 0, 0.6);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          opacity: 0;
          transition: opacity 0.3s ease;
          color: #fff;
          font-weight: 700;
          font-size: 14px;
        }

        .header-artwork-container.editable:hover .edit-artwork-overlay {
          opacity: 1;
        }

        .edit-badge {
          position: absolute;
          top: 12px;
          right: 12px;
          width: 28px;
          height: 28px;
          background: var(--r-primary);
          color: var(--r-on-primary);
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
          z-index: 10;
          border: 2px solid rgba(255, 255, 255, 0.2);
        }

        .opacity-50 {
          opacity: 0.5;
        }

        .header-artwork-placeholder {
          width: 100%;
          height: 100%;
          background: var(--studio-surface-raised);
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 80px;
        }

        .header-info {
          flex: 1 1 340px;
          min-width: 0;
          display: flex;
          flex-direction: column;
        }

        .release-meta-line {
          margin: 0 0 14px;
          color: var(--color-muted);
          font-size: 14px;
          font-weight: 600;
        }

        .release-title-lg {
          /* Was a fixed 84px — a long title then wrapped into a giant block
             that dwarfed the artwork. Now it scales and caps sensibly, and
             long words wrap instead of forcing the artwork to shrink. */
          font-size: clamp(36px, 4.6cqi, 68px);
          font-weight: 900;
          line-height: 1.1;
          padding-bottom: 0.08em;
          margin-bottom: 20px;
          letter-spacing: -0.03em;
          overflow-wrap: anywhere;
          max-width: 18ch;
        }

        .release-artist-row {
          display: flex;
          align-items: center;
          gap: 12px;
          margin: 14px 0 22px;
          font-size: 16px;
        }

        .artist-avatar {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: var(--r-surface-highest);
        }

        /* The linked credit renders through <Link>, which styled-jsx does not
           scope, so reach it through the scoped row. */
        .artist-name,
        .release-artist-row :global(a.artist-name) {
          font-weight: 800;
          color: #fff;
          transition: color 0.2s;
        }
        .release-artist-row :global(a.artist-name) {
          cursor: pointer;
        }
        .release-artist-row :global(a.artist-name:hover) {
          color: var(--r-primary-soft);
          text-decoration: underline;
        }

        .header-actions {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          flex-wrap: wrap;
          padding-top: 4px;
        }

        .header-action-group {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }

        .header-action-group--primary {
          flex: 1 1 520px;
        }

        .header-action-group--owner {
          flex: 0 1 auto;
          justify-content: flex-end;
          padding: 6px;
          border: 1px solid rgba(255,255,255,0.06);
          border-radius: 999px;
          background: rgba(255,255,255,0.03);
        }

        .btn-play-all {
          background: #fff !important;
          color: #000 !important;
          font-weight: 700 !important;
          border-radius: 50px !important;
          padding: 0 40px !important;
          height: 56px !important;
        }

        .btn-save {
          border-radius: 50px !important;
          padding: 0 32px !important;
          height: 56px !important;
          border-color: rgba(255, 255, 255, 0.2) !important;
        }

        .btn-retry,
        .btn-produce-stems {
          border-radius: 50px !important;
          padding: 0 24px !important;
          height: 44px !important;
          font-weight: 800 !important;
          white-space: nowrap;
        }

        .btn-produce-stems {
          border-color: var(--color-primary) !important;
          color: var(--color-primary) !important;
          background: rgba(var(--color-accent-rgb), 0.06) !important;
        }

        .btn-mixer {
          border-radius: 50px !important;
          padding: 0 24px !important;
          height: 56px !important;
          border-color: var(--r-primary-soft) !important;
          color: var(--r-primary-soft) !important;
          font-weight: 700 !important;
          transition: all 0.2s ease !important;
        }

        .btn-mixer:hover,
        .btn-mixer.active {
          background: var(--r-primary) !important;
          color: var(--r-on-primary) !important;
        }

        .tracklist-section {
          padding: 24px;
          border-radius: 24px;
        }

        /* The list is as tall as its tracks and scrolls with the page: a fixed
         * height cut the owner's taller rows off after two and a half tracks. */
        .tracklist-scroll-container {
          overflow-x: auto;
        }

        .tracklist-scroll-container::-webkit-scrollbar {
          width: 6px;
        }

        .tracklist-scroll-container::-webkit-scrollbar-track {
          background: transparent;
        }

        .tracklist-scroll-container::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.15);
          border-radius: 3px;
        }

        .tracklist-scroll-container::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.3);
        }

        .track-table {
          width: 100%;
          border-collapse: collapse;
          text-align: left;
        }

        .track-table th {
          padding: 12px 16px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.05);
          color: var(--color-muted);
          font-size: 12px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .th-duration {
          text-align: right;
        }

        .track-row {
          transition: background 0.2s;
          cursor: pointer;
        }

        .track-row:hover {
          background: rgba(255, 255, 255, 0.05);
        }

        .track-row td {
          padding: 16px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.02);
          font-size: 14px;
        }

        .track-num {
          width: 40px;
          color: var(--color-muted);
          text-align: center;
          font-family: var(--font-mono);
        }

        .track-title-cell {
          min-width: 250px;
        }

        .track-status-cell {
          width: 140px;
          min-width: 140px;
        }

        .track-title-info {
          display: flex;
          align-items: center;
          flex-wrap: nowrap;
          gap: 8px;
        }

        .track-title-name {
          font-weight: 700;
          color: #fff;
        }

        .track-metadata-editor {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

        .track-metadata-editor input:not([type="checkbox"]) {
          min-width: 160px;
          max-width: 240px;
          padding: 7px 9px;
          border-radius: 6px;
        }

        .track-metadata-editor button {
          padding: 4px 11px;
          border: 1px solid var(--r-outline);
          border-radius: 999px;
          background: var(--r-surface-high);
          color: var(--r-on-surface);
          font: inherit;
          cursor: pointer;
        }

        .track-metadata-editor button:hover:not(:disabled) {
          background: var(--r-surface-highest);
        }

        .track-metadata-editor button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .track-metadata-editor label {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          white-space: nowrap;
        }

        .explicit-tag {
          font-size: 9px;
          background: rgba(255, 255, 255, 0.2);
          color: rgba(255, 255, 255, 0.8);
          padding: 1px 4px;
          border-radius: 2px;
          font-weight: 700;
        }

        /* Compact glass control for the owner's per-track audio replacement;
         * the Button primitive is a child component, so reach it via :global. */
        :global(.track-audio-replace-btn) {
          gap: 6px;
          min-height: 32px;
          padding: 5px 12px;
          white-space: nowrap;
          color: rgba(255, 255, 255, 0.85);
        }

        :global(.track-audio-replace-btn:hover:not(:disabled)) {
          color: #fff;
        }

        .stem-selector {
          display: flex;
          gap: 6px;
          margin-top: 8px;
        }

        .stem-btn {
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.1);
          color: var(--color-muted);
          font-size: 10px;
          font-weight: 700;
          padding: 2px 8px;
          border-radius: 4px;
          transition: all 0.2s;
          cursor: pointer;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .stem-btn:hover {
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
        }

        .stem-btn.active {
          background: var(--r-primary);
          border-color: var(--r-primary-soft);
          color: var(--r-on-primary);
        }

        .track-artist, .track-genre {
          color: var(--color-muted);
        }

        .track-duration {
          text-align: right;
          color: var(--color-muted);
          font-family: var(--font-mono);
        }

        .track-actions-cell {
          text-align: right;
          width: 120px;
        }

        .track-row:hover .track-action-menu-trigger {
          opacity: 1;
        }

        .th-actions {
          width: 120px;
        }

        .credits-section h2 {
          font-size: 20px;
          font-weight: 800;
          margin-bottom: 16px;
        }

        .credits-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
          gap: 20px 32px;
          margin: 0;
        }

        .credit-item {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .credit-label {
          font-size: 12px;
          font-weight: 700;
          color: var(--color-muted);
          text-transform: uppercase;
        }

        .credit-value {
          margin: 0;
          font-size: 15px;
          color: #fff;
          font-weight: 600;
        }

        .loading-state, .error-state {
          display: flex;
          align-items: center;
          justify-content: center;
          height: 60vh;
          font-size: 24px;
          font-weight: 700;
          color: var(--color-muted);
        }

        /* Scene Scout supply context */
        .scene-scout-supply {
          display: grid;
          gap: 8px;
          padding: 20px 24px;
          margin-bottom: 20px;
          border-radius: 24px;
          border: 1px solid rgba(16, 185, 129, 0.25);
        }

        .scene-scout-supply__eyebrow {
          margin: 0;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #34d399;
        }

        .scene-scout-supply__body {
          margin: 0;
          font-size: 14px;
          line-height: 1.55;
          color: rgba(255, 255, 255, 0.78);
        }

        .scene-scout-supply__note {
          margin: 0;
          font-size: 13px;
          line-height: 1.5;
          color: #a1a1aa;
        }

        .scene-scout-supply__actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 16px;
          margin-top: 6px;
        }

        .scene-scout-supply__actions :global(.scene-scout-supply__cta) {
          display: inline-flex;
          align-items: center;
          min-height: 36px;
          padding: 0 16px;
          border-radius: 999px;
          background: #10b981;
          color: #04130d;
          font-size: 13px;
          font-weight: 700;
          text-decoration: none;
        }

        .scene-scout-supply__actions :global(.scene-scout-supply__cta:hover) {
          background: #34d399;
        }

        .scene-scout-supply__actions :global(.scene-scout-supply__cta:focus-visible),
        .scene-scout-supply__actions :global(.scene-scout-supply__link:focus-visible) {
          outline: 2px solid #34d399;
          outline-offset: 2px;
        }

        .scene-scout-supply__actions :global(.scene-scout-supply__link) {
          font-size: 13px;
          font-weight: 600;
          color: #10b981;
          text-decoration: none;
        }

        .scene-scout-supply__actions :global(.scene-scout-supply__link:hover) {
          color: #34d399;
          text-decoration: underline;
        }

        /* NFT Marketplace Accordion Styles */
        .nft-section {
          padding: 24px;
          border-radius: 24px;
        }

        .nft-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 24px;
        }

        .nft-title {
          font-size: 20px;
          font-weight: 800;
          color: #fff;
          margin: 0;
        }

        .nft-subtitle {
          font-size: 14px;
          color: #71717a;
          margin: 4px 0 0;
        }

        /* "Browse stems" renders through <Link>; reach it through the scoped header. */
        .nft-header :global(.nft-link) {
          font-size: 13px;
          color: #10b981;
          text-decoration: none;
          font-weight: 600;
          transition: color 0.2s;
        }

        .nft-header :global(.nft-link:hover) {
          color: #34d399;
        }

        .nft-header :global(.nft-link:focus-visible) {
          outline: 2px solid #34d399;
          outline-offset: 2px;
        }

        .nft-tracks-accordion {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .nft-tracks-scroll-container {
          max-height: 500px;
          overflow-y: auto;
        }

        .nft-tracks-scroll-container::-webkit-scrollbar {
          width: 6px;
        }

        .nft-tracks-scroll-container::-webkit-scrollbar-track {
          background: transparent;
        }

        .nft-tracks-scroll-container::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.15);
          border-radius: 3px;
        }

        .nft-tracks-scroll-container::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.3);
        }

        .nft-track-group {
          background: #232323;
          border-radius: 12px;
          border: 1px solid #2C2C2C;
          overflow: hidden;
          transition: border-color 0.2s;
        }

        .nft-track-group.expanded {
          border-color: #3f3f46;
        }

        .nft-track-header {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 20px;
          background: transparent;
          border: none;
          cursor: pointer;
          color: #fff;
          transition: background 0.2s;
        }

        .nft-track-header:hover {
          background: rgba(255, 255, 255, 0.03);
        }

        .nft-track-left {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .nft-chevron {
          font-size: 10px;
          color: #71717a;
          transition: transform 0.2s;
        }

        .nft-track-title {
          font-size: 15px;
          font-weight: 600;
        }

        .nft-stem-count {
          font-size: 12px;
          color: #71717a;
          background: #2C2C2C;
          padding: 4px 10px;
          border-radius: 12px;
        }

        .nft-batch-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 20px;
          border-bottom: 1px solid #2C2C2C;
          animation: fadeSlideIn 0.2s ease;
        }

        .nft-select-all-label {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          color: #a1a1aa;
          cursor: pointer;
          user-select: none;
          transition: color 0.15s;
        }

        .nft-select-all-label:hover {
          color: #fff;
        }

        .nft-batch-checkbox,
        .nft-stem-checkbox {
          width: 16px;
          height: 16px;
          accent-color: var(--r-primary);
          cursor: pointer;
          flex-shrink: 0;
        }

        .nft-batch-btn {
          padding: 6px 16px;
          background: var(--r-primary);
          border: none;
          border-radius: 8px;
          color: var(--r-on-primary);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.15s;
          white-space: nowrap;
        }

        .nft-batch-btn:hover {
          background: #FFFFFF;
          transform: translateY(-1px);
        }

        .nft-batch-btn:disabled {
          background: #3f3f46;
          color: #a1a1aa;
          cursor: not-allowed;
          transform: none;
          opacity: 0.8;
        }

        .nft-track-header--static,
        .nft-track-header--static:hover {
          cursor: default;
          background: transparent;
        }

        .nft-track-not-for-sale {
          margin: 0 20px 14px;
          color: #a1a1aa;
          font-size: 12px;
          line-height: 1.5;
        }

        .nft-attestation-notice {
          margin: 0 20px 14px;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid rgba(245, 158, 11, 0.24);
          background: rgba(245, 158, 11, 0.08);
          color: #fbbf24;
          font-size: 12px;
          line-height: 1.5;
        }

        .nft-stem-selected {
          border-color: rgba(255, 255, 255, 0.55) !important;
          background: rgba(255, 255, 255, 0.05) !important;
        }

        .nft-stems-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          padding: 0 20px 20px;
          animation: fadeSlideIn 0.2s ease;
        }

        @keyframes fadeSlideIn {
          from {
            opacity: 0;
            transform: translateY(-8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .nft-stem-chip {
          display: flex;
          align-items: center;
          gap: 8px;
          background: #2C2C2C;
          padding: 8px 12px;
          border-radius: 10px;
          border: 1px solid #3f3f46;
          transition: border-color 0.2s, background 0.2s;
        }

        .nft-stem-chip:hover {
          background: #3f3f46;
          border-color: #52525b;
        }

        .nft-stem-emoji {
          font-size: 16px;
        }

        .nft-stem-name {
          font-size: 13px;
          font-weight: 600;
          color: #fff;
          min-width: 60px;
        }

        .nft-stem-remix-badge {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #10b981;
          background: rgba(16, 185, 129, 0.12);
          border: 1px solid rgba(16, 185, 129, 0.3);
          border-radius: 999px;
          padding: 2px 8px;
          white-space: nowrap;
        }

        .nft-royalties-banner {
          margin-top: 24px;
          padding: 16px;
          background: #2C2C2C;
          border-radius: 12px;
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .nft-royalties-icon {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          background: #10b981;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .nft-royalties-title {
          font-size: 13px;
          font-weight: 600;
          color: #fff;
        }

        .nft-royalties-desc {
          font-size: 12px;
          color: #71717a;
        }

        /* ----------------------------------------------------------------
         * Responsive overrides (#565) — release/[id] page
         * Tablet (768–1279): tighter outer padding and header gap, smaller
         *   title, artwork 240px. Header still side-by-side.
         * Phone (<768): stack header (artwork above info), title shrinks
         *   to 36px, container padding collapses to 16px, tracklist max
         *   height shrinks for better scroll ergonomics.
         * ---------------------------------------------------------------- */
        @media (max-width: 1279px) {
          .release-details-container {
            gap: 40px;
            padding: 32px 32px 120px;
          }

          .release-header {
            gap: 32px;
          }

          .header-artwork-container {
            width: 240px;
            height: 240px;
          }

          .release-title-lg {
            font-size: clamp(36px, 5cqi, 56px);
            margin-bottom: 24px;
          }

          .release-artist-row {
            margin-bottom: 32px;
          }
        }

        @media (max-width: 767px) {
          .release-details-container {
            gap: 28px;
            padding: 16px 16px 120px;
          }

          .release-header {
            flex-direction: column;
            align-items: stretch;
            gap: 20px;
          }

          .header-artwork-container {
            width: 100%;
            max-width: 280px;
            height: auto;
            aspect-ratio: 1 / 1;
            margin: 0 auto;
          }

          .release-title-lg {
            font-size: 36px;
            margin-bottom: 12px;
            word-break: break-word;
          }

          .release-artist-row {
            margin-bottom: 20px;
            flex-wrap: wrap;
          }

          .tracklist-section {
            padding: 12px;
          }

          /* Action buttons row: "Play All" + Add to Playlist + Save to
           * Library + (Mixer / Produce Stems) crowd each other on phone.
           * Make Play All the full-width primary CTA, wrap the rest
           * beneath on their own row (#603 follow-up). */
          .header-actions {
            align-items: stretch;
            flex-wrap: wrap;
            gap: 8px;
          }

          .header-action-group {
            width: 100%;
            gap: 8px;
          }

          .header-action-group--owner {
            justify-content: stretch;
            border-radius: 14px;
          }

          .btn-play-all {
            flex-basis: 100% !important;
            height: 48px !important;
            padding: 0 20px !important;
            border-radius: 12px !important;
          }

          .header-action-group > :not(.btn-play-all) {
            flex: 1 1 calc(50% - 4px);
            min-width: 0;
            height: 40px !important;
            padding: 0 10px !important;
            font-size: 13px !important;
            border-radius: 10px !important;
          }

          /* Track table → card mode on phone. The TABLE layout's
           * column competition was squeezing the title cell to ~80px
           * and forcing 7 stem chips into a vertical single-column
           * stack (#603 feedback). Switch the whole table to block
           * layout so each track renders as a top-to-bottom card. */
          .track-table,
          .track-table tbody,
          .track-table tr {
            display: block;
            width: 100%;
          }

          .track-table thead {
            display: none;
          }

          /* Two classes, to win over the block rule above. */
          .track-table .track-row {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px 10px;
            padding: 10px 12px;
            border-bottom: 1px solid rgba(255, 255, 255, 0.04);
          }

          .track-row td {
            display: block;
            padding: 0;
            border: none;
            min-width: 0;
          }

          .track-num {
            flex: 0 0 auto;
            width: 20px;
            font-size: 13px;
            color: var(--color-muted);
            text-align: left;
            font-family: var(--font-mono);
          }

          /* Title takes the rest of the first row alongside num; use
           * flex: 1 1 0 so it absorbs the remaining width and num
           * stays inline to the left instead of wrapping above. */
          .track-title-cell {
            flex: 1 1 0;
            min-width: 0;
          }

          .track-title-cell .track-title-name {
            font-size: 15px;
            font-weight: 600;
          }

          /* Stem chips: wrap horizontally with plenty of room instead
           * of stacking in a narrow column. The whole .stem-btns-group
           * becomes a flex row with wrap so 4–6 chips fit per line. */
          .track-title-cell .stem-selector {
            width: 100%;
            margin-top: 6px;
          }

          .track-title-cell .stem-btns-group {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
          }

          .track-title-cell .stem-btn {
            flex: 0 0 auto;
          }

          /* Stem buttons should read secondary on phone — the active
           * purple-filled pill + glow was visually dominating the card
           * (#603 follow-up: "make mixer buttons secondary"). Replace
           * the solid fill with a tinted accent outline, drop the
           * glow. !important because the base .stem-btn.active rule
           * sits inside the same scoped style jsx block and can
           * otherwise win via source-order in some hydration
           * orderings. */
          .track-title-cell .stem-btn.active {
            background: rgba(var(--color-accent-rgb), 0.12) !important;
            border-color: rgba(var(--color-accent-rgb), 0.45) !important;
            color: var(--r-primary-soft) !important;
            box-shadow: none !important;
          }

          /* The artist sits on its own line under the title, and only when it
           * differs from the release's artist: repeating one name on every
           * row squeezed the titles. */
          .track-table .track-row .track-artist {
            order: 1;
            flex: 1 1 100%;
            padding: 0 0 0 30px;
            font-size: 12px;
            color: var(--color-muted);
          }

          .track-table .track-row .track-artist[data-same-artist] {
            display: none;
          }

          .track-actions-cell {
            flex: 0 0 auto;
            align-self: center;
          }

          /* Hide columns (and their placeholder) that don't fit the
           * card layout. In card mode the <td>s below still render but
           * contribute nothing — hide them so they don't take row
           * space. */
          .track-select-cell,
          .track-status-cell,
          .track-genre,
          .track-duration {
            display: none !important;
          }

          .th-select,
          .th-duration,
          .th-actions {
            display: none;
          }

          /* Info cards occupy too much vertical space on phone
           * because they're inline-styled with desktop padding +
           * 40px+ primary CTAs. Tighten paddings, buttons, and
           * typography on phone via classNames added alongside the
           * inline styles (#603 follow-up). */
          .release-rights-upgrade-card,
          .release-rights-monitor-card {
            padding: 10px 12px !important;
            margin-top: 12px !important;
            border-radius: 10px !important;
            flex-wrap: wrap;
          }

          .release-rights-upgrade-card {
            gap: 10px !important;
          }

          /* The Unlock Marketplace Rights CTA inside the upgrade card
           * is big and purple by default. Full-width but shorter on
           * phone so it reads as "next step", not as the page's
           * primary action. */
          .release-rights-upgrade-card > button,
          .release-rights-upgrade-card button {
            flex: 1 1 100%;
            min-height: 40px;
            padding: 0 14px !important;
            font-size: 13px !important;
          }

          .release-rights-monitor-card {
            margin-bottom: 12px !important;
          }

          /* The monitor card's reason paragraph has margin-left: 28px
           * + 0.8rem font + 1.5 line-height inline; tighten. */
          .release-rights-monitor-card p {
            margin-left: 0 !important;
            font-size: 12px !important;
            line-height: 1.4 !important;
            margin-top: 6px !important;
          }
        }
      `;
