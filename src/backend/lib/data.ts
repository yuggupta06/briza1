




export interface NavItem {
  label: string
  icon: string
  href: string
  active?: boolean
  shortcut?: string
  badge?: number
  dot?: boolean
  accentIcon?: boolean
}


export const currentUserStoryAvatar =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuApv7RQH_cSKl3dGBEg5XgsVnRNC9GAljpJxN3o2m6V1Ib0Jcf6qJSnH6Z_XWTLqdGcH4x1umBBjY-34QmLvHptlunSYl2gEShmsMU9vrrlodSCuZwSYUTb4NfhWBkrqKjrqe4QjHfS-QsbrxNy8QfMHTTIKQOEmA2Ica7u_8qBx9Z_nGIX7PlKsiPv_wifdCNnHpsxpVsRR8EbvLwzxOfoXx3CUEDjMqRDaT773j0'

export const currentUserCardAvatar =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuDK3aXUxVLO1SgAVoISyD_gzGAM2PnTdyFVAHbxBlysn6NWpSRZFzkKWG_GAstdnHERxO-HF2dfvIOvL-SOTyWXZDnDmS9TZmCkagan1xwdHpyF6REoAF_fdeNC-rY6e2pJ-4vG8ZT9DE-HYorA7WpVOf_MBeG0zP_DjEQsFGEeP3o5Lr8z4ydlk33N0iSqJ0dcN8jzafWACv6bSieDhfhMW-tzTV1PEt0lUDIMe34'

export const sidebarNav: NavItem[] = [
  { label: 'Home', icon: 'home', href: '/', active: true },
  { label: 'Search', icon: 'search', href: '/search', shortcut: '⌘K' },
  { label: 'Upload', icon: 'add_circle', href: '/upload', dot: true, accentIcon: true },
  { label: 'Messages', icon: 'mail', href: '/messages',},
  { label: 'Profile', icon: 'person', href: '/profile' },
]

export const mobileNav: NavItem[] = [
  { label: 'Home', icon: 'home', href: '/', active: true },
  { label: 'Search', icon: 'search', href: '/search' },
  { label: 'Upload', icon: 'add_box', href: '/upload', accentIcon: true },
  { label: "Reels", icon: "movie", href: "/reels" },
  { label: 'Profile', icon: 'person', href: '/profile' },
]


export const footerLinks: string[] = ['About', 'Help', 'Press', 'API', 'Jobs', 'Privacy', 'Terms']
