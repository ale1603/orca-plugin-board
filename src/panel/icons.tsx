import type { ReactNode } from 'react'

// Small line icons drawn in the text color. Decorative: the control or text beside each one
// carries the meaning.
function Icon({ children, size = 14 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export const MoreIcon = () => (
  <Icon>
    <circle cx="3.5" cy="8" r="0.6" fill="currentColor" />
    <circle cx="8" cy="8" r="0.6" fill="currentColor" />
    <circle cx="12.5" cy="8" r="0.6" fill="currentColor" />
  </Icon>
)

export const BoltIcon = () => (
  <Icon size={12}>
    <path d="M9 1.75 3.75 9h4l-1 5.25L12.25 7h-4z" />
  </Icon>
)

export const InfoIcon = () => (
  <Icon>
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7.25v3.5" />
    <circle cx="8" cy="5" r="0.4" fill="currentColor" />
  </Icon>
)

export const AlertIcon = () => (
  <Icon>
    <path d="M7.13 2.5a1 1 0 0 1 1.74 0l5.4 9.5a1 1 0 0 1-.87 1.5H2.6a1 1 0 0 1-.87-1.5z" />
    <path d="M8 6.25v3" />
    <circle cx="8" cy="11.25" r="0.4" fill="currentColor" />
  </Icon>
)

export const LockIcon = () => (
  <Icon>
    <rect x="3" y="7" width="10" height="7" rx="1.5" />
    <path d="M5.25 7V5a2.75 2.75 0 0 1 5.5 0v2" />
  </Icon>
)

export const CloseIcon = () => (
  <Icon size={12}>
    <path d="m4 4 8 8M12 4l-8 8" />
  </Icon>
)

export const PlusIcon = () => (
  <Icon>
    <path d="M8 3.25v9.5M3.25 8h9.5" />
  </Icon>
)

export const SearchIcon = () => (
  <Icon>
    <circle cx="7.25" cy="7.25" r="4.25" />
    <path d="m10.5 10.5 3 3" />
  </Icon>
)

export const PencilIcon = () => (
  <Icon>
    <path d="M10.5 2.75a1.4 1.4 0 0 1 2 2l-7.75 7.75-2.75.75.75-2.75z" />
    <path d="m9.5 3.75 2 2" />
  </Icon>
)

export const TrashIcon = () => (
  <Icon>
    <path d="M2.75 4.25h10.5M6.25 4.25V3a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75v1.25" />
    <path d="m4 4.25.6 8.6a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8.6" />
  </Icon>
)

export const ChevronDownIcon = () => (
  <Icon size={12}>
    <path d="m4.25 6.25 3.75 3.5 3.75-3.5" />
  </Icon>
)

export const ArrowLeftIcon = () => (
  <Icon>
    <path d="M12.75 8h-9.5M7 4.25 3.25 8 7 11.75" />
  </Icon>
)

export const ArrowRightIcon = () => (
  <Icon>
    <path d="M3.25 8h9.5M9 4.25 12.75 8 9 11.75" />
  </Icon>
)
