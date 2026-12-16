"use client"

import React from "react"

interface ClaspoLoaderProps {
  /** Size in pixels (aspect ratio 1:1, default 240) */
  size?: number
  /** Optional loading label displayed beneath the loader */
  message?: string
  /** Whether to render in a centered, full-height screen container */
  fullScreen?: boolean
  className?: string
  style?: React.CSSProperties
}

const ORBIT_DOTS = [
  { cx: 250, cy: 85, color: "#6B52F2", delay: "0.0s" },
  { cx: 349.92, cy: 117.47, color: "#7854E8", delay: "0.3s" },
  { cx: 411.68, cy: 202.47, color: "#8557DE", delay: "0.6s" },
  { cx: 411.68, cy: 307.53, color: "#9159D4", delay: "0.9s" },
  { cx: 349.92, cy: 392.53, color: "#9E5CC9", delay: "1.2s" },
  { cx: 250, cy: 425, color: "#AB5EBF", delay: "1.5s" },
  { cx: 150.08, cy: 392.53, color: "#B861B5", delay: "1.8s" },
  { cx: 88.32, cy: 307.53, color: "#C463AB", delay: "2.1s" },
  { cx: 88.32, cy: 202.47, color: "#D166A1", delay: "2.4s" },
  { cx: 150.08, cy: 117.47, color: "#DE6996", delay: "2.7s" },
]

export default function ClaspoLoader({
  size = 240,
  message,
  fullScreen = false,
  className = "",
  style = {},
}: ClaspoLoaderProps) {
  const content = (
    <div
      className={`claspo-loader-wrapper ${className}`}
      style={{
        display: "inline-flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        ...style,
      }}
      role="status"
      aria-label={message || "Loading"}
    >
      <svg
        viewBox="0 0 500 500"
        width={size}
        height={size}
        style={{
          display: "block",
          overflow: "visible",
          maxWidth: "100%",
          height: "auto",
        }}
      >
        <defs>
          {/* Bag Body Orange Gradient */}
          <linearGradient id="claspoBagGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFA842" />
            <stop offset="55%" stopColor="#F77A1F" />
            <stop offset="100%" stopColor="#E0570D" />
          </linearGradient>

          {/* Falling Box Orange Gradient */}
          <linearGradient id="claspoBoxGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFD159" />
            <stop offset="100%" stopColor="#F79426" />
          </linearGradient>

          {/* Falling Heart Pink Radial Gradient */}
          <radialGradient id="claspoHeartGrad" cx="35%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#FF8CB3" />
            <stop offset="100%" stopColor="#EB4080" />
          </radialGradient>

          {/* Falling Star Teal Radial Gradient */}
          <radialGradient id="claspoStarGrad" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#8CFFE6" />
            <stop offset="100%" stopColor="#26BFA3" />
          </radialGradient>

          {/* Subtle Ground Shadow Blur Filter */}
          <filter id="claspoShadowFilter" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" />
          </filter>
        </defs>

        <style>{`
          /* ── Bag Squash & Stretch Animation (Sync with 3 item landings) ── */
          @keyframes claspoBagSquash {
            0%, 14% { transform: scale(1, 1); }
            18% { transform: scale(1.07, 0.93); }
            24% { transform: scale(0.98, 1.02); }
            30%, 47% { transform: scale(1, 1); }
            51% { transform: scale(1.07, 0.93); }
            57% { transform: scale(0.98, 1.02); }
            63%, 80% { transform: scale(1, 1); }
            84% { transform: scale(1.07, 0.93); }
            90% { transform: scale(0.98, 1.02); }
            96%, 100% { transform: scale(1, 1); }
          }

          /* ── Ground Shadow Synchronous Pulse ── */
          @keyframes claspoShadowSquash {
            0%, 14% { transform: scale(1, 1); opacity: 0.16; }
            18% { transform: scale(1.15, 0.9); opacity: 0.25; }
            24% { transform: scale(0.95, 1.05); opacity: 0.14; }
            30%, 47% { transform: scale(1, 1); opacity: 0.16; }
            51% { transform: scale(1.15, 0.9); opacity: 0.25; }
            57% { transform: scale(0.95, 1.05); opacity: 0.14; }
            63%, 80% { transform: scale(1, 1); opacity: 0.16; }
            84% { transform: scale(1.15, 0.9); opacity: 0.25; }
            90% { transform: scale(0.95, 1.05); opacity: 0.14; }
            96%, 100% { transform: scale(1, 1); opacity: 0.16; }
          }

          /* ── Orbiting Dots Progressive Traveling Wave ── */
          @keyframes claspoDotPulse {
            0% { transform: scale(1.25); opacity: 1; }
            10% { transform: scale(0.95); opacity: 0.7; }
            20%, 80% { transform: scale(0.7); opacity: 0.45; }
            90% { transform: scale(0.95); opacity: 0.7; }
            100% { transform: scale(1.25); opacity: 1; }
          }

          /* ── Item 1 (Heart) Falling into Bag (0% to 20%) ── */
          @keyframes claspoHeartFall {
            0% {
              transform: translate(230px, 105px) rotate(-40deg);
              opacity: 1;
            }
            10% {
              transform: translate(230px, 142px) rotate(0deg);
              opacity: 1;
            }
            19% {
              transform: translate(230px, 239px) rotate(35deg);
              opacity: 1;
            }
            20%, 100% {
              transform: translate(230px, 255px) rotate(40deg);
              opacity: 0;
            }
          }

          /* ── Item 2 (Box) Falling into Bag (33.3% to 53.3%) ── */
          @keyframes claspoBoxFall {
            0%, 33.3% {
              transform: translate(252px, 105px) rotate(30deg);
              opacity: 0;
            }
            33.4% {
              transform: translate(252px, 105px) rotate(30deg);
              opacity: 1;
            }
            43.3% {
              transform: translate(252px, 142px) rotate(-15deg);
              opacity: 1;
            }
            52.3% {
              transform: translate(252px, 239px) rotate(-55deg);
              opacity: 1;
            }
            53.3%, 100% {
              transform: translate(252px, 255px) rotate(-60deg);
              opacity: 0;
            }
          }

          /* ── Item 3 (Star) Falling into Bag (66.7% to 86.7%) ── */
          @keyframes claspoStarFall {
            0%, 66.6% {
              transform: translate(272px, 105px) rotate(0deg);
              opacity: 0;
            }
            66.7% {
              transform: translate(272px, 105px) rotate(0deg);
              opacity: 1;
            }
            76.7% {
              transform: translate(272px, 142px) rotate(60deg);
              opacity: 1;
            }
            85.7% {
              transform: translate(272px, 239px) rotate(113deg);
              opacity: 1;
            }
            86.7%, 100% {
              transform: translate(272px, 255px) rotate(120deg);
              opacity: 0;
            }
          }

          .claspo-bag-anim {
            transform-origin: 250px 345px;
            animation: claspoBagSquash 3s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          }

          .claspo-shadow-anim {
            transform-origin: 250px 352px;
            animation: claspoShadowSquash 3s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          }

          .claspo-anim-heart {
            animation: claspoHeartFall 3s cubic-bezier(0.25, 0.1, 0.25, 1) infinite;
          }

          .claspo-anim-box {
            animation: claspoBoxFall 3s cubic-bezier(0.25, 0.1, 0.25, 1) infinite;
          }

          .claspo-anim-star {
            animation: claspoStarFall 3s cubic-bezier(0.25, 0.1, 0.25, 1) infinite;
          }

          .claspo-orbit-dot {
            animation: claspoDotPulse 3s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          }

          @media (prefers-reduced-motion: reduce) {
            .claspo-bag-anim,
            .claspo-shadow-anim,
            .claspo-anim-heart,
            .claspo-anim-box,
            .claspo-anim-star,
            .claspo-orbit-dot {
              transform-box: view-box;
            }
          }
        `}</style>

        {/* ── 1. Ground Shadow ── */}
        <ellipse
          className="claspo-shadow-anim"
          cx="250"
          cy="352"
          rx="64"
          ry="9"
          fill="#000000"
          filter="url(#claspoShadowFilter)"
        />

        {/* ── 2. Orbiting Dots ── */}
        <g id="claspo-orbit-ring">
          {ORBIT_DOTS.map((dot, i) => (
            <circle
              key={i}
              className="claspo-orbit-dot"
              cx={dot.cx}
              cy={dot.cy}
              r="10"
              fill={dot.color}
              style={{
                transformOrigin: `${dot.cx}px ${dot.cy}px`,
                animationDelay: dot.delay,
              }}
            />
          ))}
        </g>

        {/* ── 3. Handle (Rendered behind falling items and bag body) ── */}
        <g className="claspo-bag-anim">
          <ellipse
            cx="250"
            cy="203"
            rx="43"
            ry="48"
            fill="none"
            stroke="#D15C0F"
            strokeWidth="12"
            strokeLinecap="round"
          />
        </g>

        {/* ── 4. Floating Animated Objects (Fall into the bag opening) ── */}
        {/* Heart / Item 1 */}
        <g className="claspo-anim-heart">
          <ellipse cx="0" cy="0" rx="17" ry="17" fill="url(#claspoHeartGrad)" />
        </g>

        {/* Box / Item 2 */}
        <g className="claspo-anim-box">
          <rect x="-16" y="-16" width="32" height="32" rx="6" fill="url(#claspoBoxGrad)" />
        </g>

        {/* Star / Item 3 */}
        <g className="claspo-anim-star">
          <polygon
            points="0,-22 5.88,-8.09 20.92,-6.8 9.51,3.09 12.93,17.8 0,10 -12.93,17.8 -9.51,3.09 -20.92,-6.8 -5.88,-8.09"
            fill="url(#claspoStarGrad)"
          />
        </g>

        {/* ── 5. Bag Front (Body, Rim, Smile, Shine, Brand Name) ── */}
        <g className="claspo-bag-anim">
          {/* Main Body */}
          <rect
            x="170"
            y="200.5"
            width="160"
            height="144.5"
            rx="22"
            fill="url(#claspoBagGrad)"
          />

          {/* Top Rim */}
          <rect
            x="170"
            y="199"
            width="160"
            height="16"
            rx="8"
            fill="#FFCC80"
            fillOpacity="0.9"
          />

          {/* Left Shine Highlight */}
          <rect
            x="185"
            y="230"
            width="14"
            height="90"
            rx="7"
            fill="#FFFFFF"
            fillOpacity="0.22"
          />

          {/* Rivets */}
          <circle cx="207" cy="223" r="6" fill="#FFF2D9" />
          <circle cx="293" cy="223" r="6" fill="#FFF2D9" />

          {/* Smile Accent */}
          <path
            d="M 224 253 C 234 277, 266 277, 276 253"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="6"
            strokeLinecap="round"
            strokeOpacity="0.92"
          />

          {/* Brand Name */}
          <text
            x="250"
            y="315"
            textAnchor="middle"
            fill="#FFFFFF"
            fontFamily="var(--font-dm-sans), Inter, -apple-system, sans-serif"
            fontSize="30"
            fontWeight="700"
            letterSpacing="2"
          >
            Claspo
          </text>
        </g>
      </svg>

      {message && (
        <p
          style={{
            marginTop: 16,
            fontSize: 15,
            fontWeight: 600,
            color: "var(--text2, #747474)",
            textAlign: "center",
            letterSpacing: "0.01em",
            maxWidth: 320,
            lineHeight: 1.4,
          }}
        >
          {message}
        </p>
      )}
    </div>
  )

  if (fullScreen) {
    return (
      <div
        style={{
          minHeight: "100vh",
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--bg, #FFFFFF)",
          padding: "32px 16px",
        }}
      >
        {content}
      </div>
    )
  }

  return content
}
