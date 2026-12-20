// Contour lines projected through two overlapping waves.
export function Contours() {
  return (
    <svg
      className="contours"
      aria-hidden
      viewBox="0 0 1600 780"
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="ocean">
          <stop stopColor="#468afa" />
          <stop offset=".22" stopColor="#96bdff" />
          <stop offset=".48" stopColor="#a1c9ff" stopOpacity=".1" />
          <stop offset=".8" stopColor="#85afff" />
          <stop offset="1" stopColor="#2567ef" />
        </linearGradient>
      </defs>
      <g stroke="url(#ocean)" fill="none" strokeWidth="1">
        {Array.from({ length: 63 }, (_, i) => {
          const t = i / 62
          return (
            <path
              key={i}
              opacity={0.45 + t * 0.26}
              d={`M-10 ${160 + t * 445} C230 ${175 + t * 460} 230 ${650 - t * 430} 720 ${520 + t * 260} S1390 ${125 + 580 * t} 1610 ${160 + 320 * t}`}
            />
          )
        })}
      </g>
    </svg>
  )
}

// An exploded drawing of a 12-position accession rack.
export function Rack() {
  const slots = Array.from({ length: 12 }, (_, i) => ({
    x: 307 + 72 * ((i % 4) - Math.floor(i / 4)),
    y: 189 + 36 * ((i % 4) + Math.floor(i / 4)),
  }))
  return (
    <svg
      role="img"
      aria-label="Isometric drawing of numbered sample tubes in a rack"
      className="rack"
      viewBox="0 0 690 590"
    >
      <defs>
        <linearGradient id="glass">
          <stop stopColor="#91bbff" stopOpacity=".66" />
          <stop offset=".29" stopColor="white" stopOpacity=".85" />
          <stop offset=".73" stopColor="#a9ccff" stopOpacity=".34" />
          <stop offset="1" stopColor="#5188de" stopOpacity=".6" />
        </linearGradient>
        <linearGradient id="lid">
          <stop stopColor="#14449e" />
          <stop offset=".27" stopColor="#3977ea" />
          <stop offset=".77" stopColor="#1558c7" />
          <stop offset="1" stopColor="#08378c" />
        </linearGradient>
        <pattern id="grid" width="72" height="36" patternUnits="userSpaceOnUse">
          <path
            d="M0 0L72 36M0 36L72 0"
            stroke="#d4e1ef"
            fill="none"
            strokeWidth=".75"
          />
        </pattern>
        <g id="deck" stroke="#194ea7" strokeWidth="1.3" strokeLinejoin="round">
          <path d="M91 297l288 144 216-108v17L379 458 91 314Z" fill="#7fabfa" />
          <path d="M91 297L307 189l288 144-216 108Z" fill="#e5efff" />
          {slots.map(({ x, y }, i) => (
            <ellipse
              key={i}
              cx={x}
              cy={y + 36}
              rx="33"
              ry="16.5"
              fill="#a6c5ef"
            />
          ))}
        </g>
        <g id="tube" stroke="#194ea7" strokeWidth="1.2">
          <path
            d="M-25 -117V57Q-25 91 0 100Q25 91 25 57V-117Z"
            fill="url(#glass)"
          />
          <path
            d="M-21 9V59Q-21 88 0 95Q21 88 21 59V9Z"
            fill="#4987f4"
            opacity=".7"
          />
          <ellipse rx="21" ry="10" cy="9" fill="#96b9ff" />
          <path d="M-25 -92q25 22 50 0v54q-25 22-50 0Z" fill="white" />
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              d={`M${i * 3 - 16} ${-74 - Math.pow(i - 5.5, 2) / 6}v25`}
              strokeWidth={[1, 3, 1, 2, 1][i % 5]}
            />
          ))}
          <path d="M-30 -145q30-20 60 0v29c0 19-60 19-60 0Z" fill="url(#lid)" />
          {Array.from({ length: 17 }, (_, i) => (
            <path
              key={i}
              d={`M${i * 3.4 - 27} ${-127 - Math.pow(i - 8, 2) / 9}v15`}
              stroke="white"
              opacity=".42"
            />
          ))}
          <ellipse rx="30" ry="15" cy="-145" fill="#5c97ff" />
          <ellipse rx="23" ry="11" cy="-145" fill="#3478ef" stroke="#b9daff" />
        </g>
      </defs>
      <rect width="690" height="590" fill="url(#grid)" />
      <use href="#deck" y="80" opacity=".85" />
      {[
        [99, 301],
        [380, 436],
        [585, 333],
      ].map(([x, y]) => (
        <path
          key={x}
          d={`M${x} ${y}v80l10 5v-80Z`}
          fill="#a4c6ff"
          stroke="#194ea7"
        />
      ))}
      <use href="#deck" />
      {slots.map(({ x, y }, i) =>
        [0, 1, 2, 4, 6, 7, 9, 10].includes(i) ? (
          <use key={i} href="#tube" x={x} y={y + (i === 2 ? -73 : 26)} />
        ) : null,
      )}
      <g fill="none" stroke="#174893">
        <path d="M486 43h64l40 40h72M122 406l-53 52H16" strokeDasharray="4 3" />
        <circle cx="486" cy="43" r="3" />
        <circle cx="122" cy="406" r="3" />
      </g>
      <g fontFamily="monospace" fontSize="14" fill="#164899">
        <text x="592" y="75">
          A03
        </text>
        <text x="16" y="450">
          R-12
        </text>
      </g>
    </svg>
  )
}
