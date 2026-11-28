import { DropdownMenu } from 'radix-ui'
import { Link, useLocation } from 'react-router'
import { useSession } from '../api/auth.queries.tsx'
import { LogoutIcon, MoreIcon } from './icons.tsx'
import { manageItems } from './nav-items.ts'
import { navIcons } from './nav-icons.tsx'
import './MobileMenu.css'

/** "Altro" nella barra inferiore del telefono: conti, clienti, voci, ricorrenze ed uscita. */
export default function MobileMenu() {
  const { signOut } = useSession()
  const { pathname } = useLocation()
  const inManage = manageItems.some((item) => pathname.startsWith(item.to))
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="mobile-nav__item" aria-current={inManage ? 'page' : undefined}>
        <MoreIcon />
        <span className="mobile-nav__label">Altro</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="mobile-menu" side="top" align="end" sideOffset={8}>
          {manageItems.map((item) => (
            <DropdownMenu.Item key={item.to} asChild>
              <Link to={item.to} className="mobile-menu__item">
                {navIcons[item.to]}
                {item.label}
              </Link>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="mobile-menu__separator" />
          <DropdownMenu.Item className="mobile-menu__item" onSelect={() => void signOut()}>
            <LogoutIcon />
            Esci
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
