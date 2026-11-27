import type { ReactNode } from 'react'

/** Inline Lucide outlines (24x24, stroke 2) used by the site-monitor screens. */
function Svg({ size, children }: { size: number; children: ReactNode }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}

export const ChevronLeft = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="m15 18-6-6 6-6" /></Svg>
)
export const ChevronRight = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="m9 18 6-6-6-6" /></Svg>
)
export const ChevronDown = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="m6 9 6 6 6-6" /></Svg>
)
export const Calendar = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M8 2v4M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /></Svg>
)
export const FileClock = ({ size = 26 }: { size?: number }) => (
  <Svg size={size}><path d="M16 22h2a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v3" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><circle cx="8" cy="16" r="6" /><path d="M9.5 17.5 8 16.25V14" /></Svg>
)
export const CloudOff = ({ size = 18 }: { size?: number }) => (
  <Svg size={size}><path d="m2 2 20 20" /><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193" /><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07" /></Svg>
)
export const AlertTriangle = ({ size = 26 }: { size?: number }) => (
  <Svg size={size}><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4M12 17h.01" /></Svg>
)
export const FilterX = ({ size = 26 }: { size?: number }) => (
  <Svg size={size}><path d="M13.013 3H2l8 9.46V19l4 2v-8.54l.9-1.055" /><path d="m22 3-5 5M17 3l5 5" /></Svg>
)
export const Inbox = ({ size = 26 }: { size?: number }) => (
  <Svg size={size}><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11" /></Svg>
)
export const Lock = ({ size = 26 }: { size?: number }) => (
  <Svg size={size}><rect width="18" height="11" x="3" y="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></Svg>
)
export const Folder = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" /></Svg>
)
export const Plus = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><path d="M5 12h14M12 5v14" /></Svg>
)
export const Minus = ({ size = 14 }: { size?: number }) => (
  <Svg size={size}><path d="M5 12h14" /></Svg>
)
export const ExternalLink = ({ size = 16 }: { size?: number }) => (
  <Svg size={size}><path d="M15 3h6v6M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></Svg>
)
