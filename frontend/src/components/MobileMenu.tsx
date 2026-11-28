import { DropdownMenu } from 'radix-ui'
import { Link } from 'react-router'
import { useSession } from '../api/auth.queries.tsx'
import { KebabIcon, LogoutIcon } from './icons.tsx'
import { manageItems } from './nav-items.ts'
import { navIcons } from './nav-icons.tsx'
import './MobileMenu.css'

/** Menu del telefono, in alto a destra: gestione (conti, voci, ricorrenze, clienti) ed uscita. */
export default function MobileMenu() {
  const { signOut } = useSession()
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="mobile-menu__trigger" aria-label="Menu">
        <KebabIcon />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="mobile-menu" align="end" sideOffset={4}>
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
