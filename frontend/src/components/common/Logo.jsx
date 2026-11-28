export function Logo({ showTagline = false }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M16 2.5L27 6.5V15.5C27 22.3 22.3 27.6 16 29.8C9.7 27.6 5 22.3 5 15.5V6.5L16 2.5Z"
          fill="#121c29"
          stroke="#38bdf8"
          strokeWidth="1.8"
        />
        <rect x="9.5" y="13" width="13" height="6" rx="3" fill="#0b111a" stroke="#2d3c50" strokeWidth="1.2" />
        <circle cx="19" cy="16" r="2.2" fill="#38bdf8" />
      </svg>
      <div>
        <div
          style={{
            fontWeight: 700,
            fontSize: '15px',
            letterSpacing: '-0.02em',
            color: 'var(--text-primary)',
            lineHeight: 1.15
          }}
        >
          FlagGuard
        </div>
        {showTagline && (
          <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Detect configuration drift. Prevent unsafe releases.
          </div>
        )}
      </div>
    </div>
  );
}
