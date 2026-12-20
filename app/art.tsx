const themes = [
  ['#c5b5ff', '#ffdb36', '#ff765d', '#a48bea'],
  ['#9bddfb', '#ff957c', '#a99aff', '#77b6ed'],
  ['#ffb9cf', '#ffe562', '#56cba3', '#fa93b2'],
  ['#9ee6cf', '#edaff8', '#ffe55b', '#63c7b2'],
  ['#ffd497', '#ace2fa', '#fd7b67', '#ffb661'],
]
export function Sky({ index = 0 }: { index?: number }) {
  const [sky, star, shoe, shade] = themes[index % themes.length]
  const ink = '#1c1921'
  return (
    <div className="sky" style={{ background: sky }}>
      <svg
        viewBox="0 0 600 190"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
        stroke={ink}
        strokeWidth={2.6}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      >
        <g fill={shade} stroke="none">
          <path d="M-170 142h150q34-50 72-20 17-11 38 3 35-6 44 31h29q21 0 25 18H-170z" />
          <path d="M760 62H643q-40-18-60 12-36-14-55 23-26-8-35 16h270z" />
        </g>
        <g fill="#fffdf4" strokeWidth="2.2">
          <path d="M-180 115H-15q26-28 55-10c8-39 65-42 73 0 21-7 37 10 34 24h11q20 0 24 18H-180" />
          <path d="M510 89q0-15 21-15 7-20 32-16 12-47 56-32h150v63z" />
          <path d="M80 105q17-13 34 0M565 58q10 3 13 11M41 105q7 2 11 8" />
        </g>
        <path d="M12 161h67m18 0h19M548 100h47m-98-44h19M80 37h30M407 162h37m7 0h9" strokeWidth={2} />
        {[
          [155, 46, 16],
          [461, 104, 17],
          [544, 149, 10],
          [235, 23, 7],
          [32, 52, 7],
          [435, 32, 8],
          [133, 172, 7],
        ].map(([x, y, r], i) => (
          <path
            key={i}
            transform={'translate(' + x + ' ' + y + ') scale(' + r / 16 + ')'}
            strokeWidth={i < 2 ? 2.3 : 3}
            fill={i === 0 || i === 2 ? '#ffeb70' : i === 1 ? 'white' : ink}
            d="M0-18C2-5 5-2 14 0 4 2 3 5 0 18-3 5-5 2-14 0-5-2-3-5 0-18Z"
          />
        ))}
        <g fill={ink} stroke="none">
          {[
            [198, 129],
            [116, 52],
            [60, 26],
            [391, 89],
            [492, 146],
            [473, 53],
            [574, 128],
            [213, 61],
            [420, 131],
          ].map(([x, y], i) => (
            <circle cx={x} cy={y} r={i % 2 === 0 ? 2.8 : 1.9} key={i} />
          ))}
        </g>
        <ellipse cx="302" cy="177" rx="80" ry="5.7" fill={shade} stroke="none" />
        <g strokeWidth={2.4}>
          <path d="M191 72h39m-20 10h10m-29 74h42m-5 7h15m-38-68h-27m-9 0h-6m85-61-19-11m12 22-11-2" />
        </g>
        <g transform="translate(4 -1)" strokeWidth={3}>
          {/* Springy legs and two high-top sneakers */}
          <path d="M283 112Q270 143 242 149M315 109q5 38 35 42" strokeWidth="11" />
          <g transform="translate(247 150) rotate(27)">
            <path fill="white" d="M0-11h12q4 0 4 7V7q-1 5-7 4L-4 9Z" />
            <path
              fill={shoe}
              d="M4-10c-4-1-10-1-14-5-6-4-1-15-9-20q-10-6-17 8-7 14 9 31l23 13q5 2 8-4l-11-9Z"
            />
            <path fill="white" d="M-34-33q-15 16 6 40l23 15q8 4 10-6l-24-15q-16-16-11-31z" />
            <path d="M-17-16l-7 5m10 1-5 5" stroke="white" strokeWidth="3.5" />
            <path d="M-4-9q-3 6 3 8" />
          </g>
          <g transform="translate(350 150) rotate(-23)">
            <path fill="white" d="M-14-10q0-5 5-5H4l2 20-16 1Z" />
            <path fill={shoe} d="M-10-3q3-6 11-1l6-8q7-11 22-9 17 2 17 24v11h-59q-4-9 3-17Z" />
            <path fill="white" d="M26-20Q44-22 46 3L45 8H23q-4-16 3-28Z" />
            <path fill="white" d="M-16 9q28 4 62-4l1 7q0 7-34 7h-27q-4-1-2-10Z" />
            <path stroke="white" strokeWidth="3.7" d="M4-8l7 6m-2-12 7 6" />
            <circle cx="-5" cy="3" r="3" fill="white" strokeWidth="1.5" />
          </g>
          {/* Swinging briefcase */}
          <path d="M258 83q-23-1-39 23m119-17q23 10 38-28" strokeWidth="9" />
          <g transform="translate(209 115) rotate(-23)">
            <path d="M-13 6v-8q0-6 7-6H6q7 0 7 6v8" strokeWidth="6" />
            <rect x="-28" y="3" width="56" height="35" rx="5" fill="#fa815b" />
            <path fill="#ff9a79" d="M-28 8q0-6 6-6h44q6 0 6 6v7q-23 10-56 0z" />
            <rect x="-4" y="15" width="9" height="8" rx="2" fill="#ffe457" strokeWidth="2" />
            <path fill="white" d="M4-19q-4-6-12-2-12 4-9 14 0 8 7 6 5 5 10 1 5 0 7-6 9 1 7-7z" />
            <path d="M-10-2l-1-4M0-1v-5" />
            <rect
              x="4"
              y="-25"
              width="14"
              height="18"
              rx="6"
              fill="white"
              transform="rotate(29 11 -16)"
            />
          </g>
          {/* Wave */}
          <g fill="white" transform="translate(376 55) rotate(16)">
            <path d="M-12 7q-13-5-10-12 2-6 12 0l-4-19q-1-9 5-10 5 0 8 11l4 10 5-16q2-9 8-7 7 1 3 13l-4 12q14 5 4 15-1 11-17 15L-9 16Z" />
            <path
              d="M-10-5q10 2 10 10M15-11Q3-14 3-5q2 6 10 4M20-2q-12-2-12 3 0 4 8 5"
              strokeWidth="2.5"
            />
            <rect x="-11" y="10" width="21" height="9" rx="4.5" />
          </g>
          <path d="M403 26l8-8m-5 20 12-2" />
          {/* A little star with somewhere to be */}
          <g transform="rotate(-9 299 78)">
            <path
              fill={star}
              strokeWidth={3.7}
              d="M282 31Q299-2 315 31l12 23 27 5q34 4 9 28l-22 18 2 24q2 30-22 17l-26-16-27 12q-26 13-21-15l6-26-18-20q-24-26 10-28l26-2Z"
            />
            <g fill={ink} stroke="none">
              <ellipse cx="293" cy="72" rx="5.5" ry="12" />
              <ellipse cx="322" cy="72" rx="5.5" ry="12" />
              <g fill="#ff8968">
                <ellipse cx="275" cy="89" rx="8" ry="4.5" />
                <ellipse cx="337" cy="89" rx="8" ry="4.5" />
              </g>
            </g>
            <path fill={ink} d="M285 91q19 10 43-1-9 25-24 23-13-2-19-22Z" />
            <path fill="#ff7466" d="M294 106q10-10 23 2-12 12-23-2Z" strokeWidth={2.1} />
            <path d="M281 94q1-4 6-5m37-1q6 0 7 5" strokeWidth="2.6" />
          </g>
        </g>
      </svg>
    </div>
  )
}

export function Logo({ company, direct }: { company: string; direct?: boolean }) {
  if (direct)
    return (
      <span className="logo directLogo" aria-hidden="true">
        {Array.from(company)[0]?.toUpperCase()}
      </span>
    )
  return (
    <span className="logo" aria-hidden="true">
      {company === 'Figma' ? (
        <svg viewBox="0 0 24 36" width="25" height="36">
          <path fill="#F24E1E" d="M6 0a6 6 0 000 12h6V0Z" />
          <path fill="#ff7262" d="M12 0v12h6a6 6 0 000-12Z" />
          <path fill="#a259ff" d="M6 12a6 6 0 000 12h6V12Z" />
          <circle cx="18" cy="18" r="6" fill="#1abcfe" />
          <path fill="#0acf83" d="M6 24a6 6 0 106 6v-6Z" />
        </svg>
      ) : company === 'Linear' ? (
        <svg viewBox="0 0 36 36" width="36" height="36">
          <circle cx="18" cy="18" r="16" fill="#575bc7" />
          <path d="M0 8l28 28M0 15l21 21M0 22l14 14" stroke="white" strokeWidth="2" />
        </svg>
      ) : company === 'Vercel' ? (
        '▲'
      ) : company === 'Notion' ? (
        <b style={{ fontFamily: 'Georgia' }}>N</b>
      ) : (
        <b
          style={{
            color:
              company === 'Airbnb'
                ? '#ff435a'
                : company === 'Sweetgreen' || company === 'Duolingo'
                  ? '#488508'
                  : '#322969',
          }}
        >
          {company[0]}
        </b>
      )}
    </span>
  )
}
export function Hint({ right = false }: { right?: boolean }) {
  return (
    <div aria-hidden className={'hint ' + (right ? 'right' : 'left')}>
      <span>
        Swipe {right ? 'right' : 'left'}
        <br />
        to <em>{right ? 'save' : 'pass'}</em>
      </span>
      <svg
        width="96"
        height="57"
        viewBox="0 0 96 57"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 5c1 24 28 48 43 34 13-14-5-23-8-9-4 18 28 23 50-1M73 29l18-2-3 18" />
      </svg>
    </div>
  )
}
