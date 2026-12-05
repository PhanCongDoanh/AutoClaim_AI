import {
  AlertCircle,
  BarChart3,
  Bell,
  Car,
  ChevronDown,
  History,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ROLE_HOME_PATH, type Role } from '@/contexts/auth'
import { useAuth } from '@/hooks/useAuth'
import { formatShortDateTime, getDueState, getOverdueDuration } from '@/lib/format'
import { getInitials, ROLE_LABELS } from '@/lib/people'
import { cn } from '@/lib/utils'
import { adminService } from '@/services/adminService'
import { vehicleService } from '@/services/vehicleService'
import type { InspectionHistoryItem, VehicleResponse } from '@/types'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Only active on an exact match (index routes). */
  end?: boolean
  /** Shown in the nav but not navigable yet (no route). */
  disabled?: boolean
}

const NAV_ITEMS_BY_ROLE: Record<Role, NavItem[]> = {
  STAFF: [
    // Check-in / check-out are started from a vehicle card, so they are not menu entries.
    { to: '/staff', label: 'Danh sách xe', icon: Car, end: true },
    { to: '/staff/history', label: 'Lịch sử thuê xe', icon: History },
  ],
  ADMIN: [
    { to: '/admin/vehicles', label: 'Quản lý xe', icon: Car },
    { to: '/admin/staff', label: 'Nhân viên', icon: Users },
    { to: '/admin/history', label: 'Lịch sử thuê xe', icon: History },
    { to: '/admin/statistics', label: 'Thống kê', icon: BarChart3 },
  ],
}

const AVATAR_COLORS: Record<Role, string> = {
  ADMIN: 'bg-gradient-to-br from-violet-500 to-purple-700',
  STAFF: 'bg-gradient-to-b from-[#3b7bf6] to-[#1d4fd8]',
}

const DESKTOP_TAB_BASE =
  'group relative inline-flex h-full items-center whitespace-nowrap px-1 text-[15px] font-semibold transition-colors'

export default function Header() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false)
  const [overdueVehicles, setOverdueVehicles] = useState<VehicleResponse[]>([])
  const [maintenanceVehicles, setMaintenanceVehicles] = useState<VehicleResponse[]>([])
  const [recentOverrides, setRecentOverrides] = useState<InspectionHistoryItem[]>([])
  const navItems = user ? NAV_ITEMS_BY_ROLE[user.roleName] : []
  const isAdmin = user?.roleName === 'ADMIN'

  const fetchNotifications = useCallback(() => {
    if (!user) return
    vehicleService
      .getVehicles({ status: 'RENTED' })
      .then((vehicles) => {
        setOverdueVehicles(vehicles.filter((v) => getDueState(v.expectedReturnAt) === 'overdue'))
      })
      .catch(() => {})

    if (user.roleName === 'ADMIN') {
      vehicleService
        .getVehicles({ status: 'MAINTENANCE' })
        .then((vehicles) => {
          setMaintenanceVehicles(vehicles)
        })
        .catch(() => {})

      adminService
        .getHistory({ hasOverride: true, page: 0, size: 5 })
        .then((page) => {
          setRecentOverrides(page.items)
        })
        .catch(() => {})
    }
  }, [user])

  useEffect(() => {
    if (!user) return
    fetchNotifications()
    const timer = setInterval(fetchNotifications, 30_000)
    return () => {
      clearInterval(timer)
    }
  }, [user, fetchNotifications])

  const totalNotifications = isAdmin
    ? maintenanceVehicles.length + recentOverrides.length + overdueVehicles.length
    : overdueVehicles.length

  function handleLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <header className="sticky top-0 z-30 border-b border-white/70 bg-white/80 shadow-[0_8px_24px_-18px_rgba(30,64,175,0.35)] backdrop-blur-xl">
      <div className="flex h-[68px] items-center justify-between gap-4 px-4 lg:px-8">
        <div className="flex h-full items-center gap-6 xl:gap-8">
          <Link to={user ? ROLE_HOME_PATH[user.roleName] : '/login'} className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-b from-[#3b7bf6] to-[#1d4fd8] text-white shadow-[0_6px_14px_-6px_rgba(37,99,235,0.7)]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <span className="leading-tight">
              <span className="block text-[17px] font-bold tracking-tight text-slate-900">AutoClaim AI</span>
              <span className="block whitespace-nowrap text-[11px] font-medium text-slate-500">Hệ thống kiểm định xe</span>
            </span>
          </Link>

          <nav className="hidden h-full items-stretch gap-1 lg:flex" aria-label="Điều hướng chính">
            {navItems.map(({ to, label, icon: Icon, end, disabled }) =>
              disabled ? (
                <span
                  key={to}
                  className={cn(DESKTOP_TAB_BASE, 'cursor-not-allowed text-slate-700/80')}
                  title="Sắp ra mắt"
                  aria-disabled="true"
                >
                  <span className="inline-flex h-10 items-center gap-2 rounded-xl px-3.5">
                    <Icon className="h-[18px] w-[18px]" strokeWidth={2.1} />
                    {label}
                  </span>
                </span>
              ) : (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    cn(DESKTOP_TAB_BASE, isActive ? 'text-brand-600' : 'text-slate-800 hover:text-brand-600')
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={cn(
                          'inline-flex h-10 items-center gap-2 rounded-xl px-3.5 transition-colors',
                          isActive ? 'bg-[#e4edfd]' : 'group-hover:bg-slate-100/80',
                        )}
                      >
                        <Icon className="h-[18px] w-[18px]" strokeWidth={2.1} />
                        {label}
                      </span>
                      <span
                        className={cn(
                          'absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-brand-600 transition-opacity',
                          isActive ? 'opacity-100' : 'opacity-0',
                        )}
                        aria-hidden="true"
                      />
                    </>
                  )}
                </NavLink>
              ),
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
          {/* Notification Bell Popover */}
          {user && (
            <DropdownMenu
              open={isNotificationsOpen}
              onOpenChange={(open) => {
                setIsNotificationsOpen(open)
                if (open) fetchNotifications()
              }}
            >
              <DropdownMenuTrigger
                className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white/90 text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Thông báo (${totalNotifications})`}
              >
                <Bell className="h-[18px] w-[18px]" />
                {totalNotifications > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white shadow-sm ring-2 ring-white animate-pulse">
                    {totalNotifications > 99 ? '99+' : totalNotifications}
                  </span>
                )}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 sm:w-[400px] p-2 space-y-1.5">
                <div className="flex items-center justify-between border-b px-2 pb-2 pt-1">
                  <span className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Bell className="h-4 w-4 text-brand-600" />
                    {isAdmin ? 'Thông báo quản trị' : 'Cảnh báo xe quá hạn'}
                  </span>
                  {totalNotifications > 0 && (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                      {totalNotifications} mục
                    </span>
                  )}
                </div>

                {totalNotifications === 0 ? (
                  <div className="py-6 text-center text-xs text-muted-foreground">
                    <p className="font-medium text-slate-700">
                      {isAdmin ? 'Không có thông báo mới' : 'Không có xe quá hạn'}
                    </p>
                    <p className="mt-0.5">
                      {isAdmin
                        ? 'Không có xe chờ duyệt bảo trì, ca override mới hay xe quá hạn.'
                        : 'Tất cả xe đang cho thuê đều đang trong hạn trả.'}
                    </p>
                  </div>
                ) : (
                  <div className="max-h-96 overflow-y-auto space-y-3 py-1 pr-0.5">
                    {/* Admin Section 1: Vehicles in MAINTENANCE */}
                    {isAdmin && maintenanceVehicles.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider text-amber-700">
                          <span className="inline-flex items-center gap-1">
                            <Wrench className="h-3 w-3" />
                            Chờ nghiệm thu bảo trì
                          </span>
                          <span>{maintenanceVehicles.length}</span>
                        </p>
                        {maintenanceVehicles.map((v) => (
                          <div
                            key={v.vehicleId}
                            className="rounded-lg border border-amber-200/80 bg-amber-50/60 p-2.5 text-xs transition-colors hover:bg-amber-50 cursor-pointer"
                            onClick={() => {
                              setIsNotificationsOpen(false)
                              navigate(`/admin/maintenance/${v.vehicleId}`)
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                              <span className="truncate">{v.model}</span>
                              <span className="shrink-0 rounded border border-amber-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-amber-800">
                                {v.licensePlate}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-2 text-slate-600">
                              <span className="truncate">
                                {v.damageCount && v.damageCount > 0
                                  ? `${v.damageCount} vết hư hại chờ xử lý`
                                  : 'Cần kiểm tra bảo trì'}
                              </span>
                              <span className="shrink-0 font-semibold text-amber-700">Nghiệm thu →</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Admin Section 2: Recent Override Sessions */}
                    {isAdmin && recentOverrides.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider text-rose-700">
                          <span className="inline-flex items-center gap-1">
                            <ShieldAlert className="h-3 w-3" />
                            Phiên kiểm định có Override AI
                          </span>
                          <span>{recentOverrides.length} gần nhất</span>
                        </p>
                        {recentOverrides.map((item) => (
                          <div
                            key={item.checkOutSessionId}
                            className="rounded-lg border border-rose-200/80 bg-rose-50/50 p-2.5 text-xs transition-colors hover:bg-rose-50 cursor-pointer"
                            onClick={() => {
                              setIsNotificationsOpen(false)
                              navigate(`/admin/history/${item.checkOutSessionId}`)
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                              <span className="truncate">{item.model}</span>
                              <span className="shrink-0 rounded border border-rose-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-rose-700">
                                {item.licensePlate}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between gap-2 text-slate-600">
                              <span className="truncate">NV: {item.checkOutStaffName ?? '—'}</span>
                              <span className="shrink-0 font-semibold text-rose-700">
                                {item.overriddenCount} lỗi đã loại
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Trả xe: {formatShortDateTime(item.checkOutAt)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Section 3: Overdue Rented Vehicles (Both Admin & Staff) */}
                    {overdueVehicles.length > 0 && (
                      <div className="space-y-1.5">
                        {isAdmin && (
                          <p className="flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-wider text-red-700">
                            <span className="inline-flex items-center gap-1">
                              <AlertCircle className="h-3 w-3" />
                              Xe quá hạn trả
                            </span>
                            <span>{overdueVehicles.length}</span>
                          </p>
                        )}
                        {overdueVehicles.map((v) => {
                          const duration = getOverdueDuration(v.expectedReturnAt)
                          return (
                            <div
                              key={v.vehicleId}
                              className="rounded-lg border border-red-100 bg-red-50/50 p-2.5 text-xs transition-colors hover:bg-red-50 cursor-pointer"
                              onClick={() => {
                                setIsNotificationsOpen(false)
                                if (isAdmin) {
                                  navigate('/admin/vehicles', { state: { tab: 'RENTED' } })
                                } else {
                                  navigate('/staff', { state: { tab: 'RENTED' } })
                                }
                              }}
                            >
                              <div className="flex items-center justify-between font-bold text-slate-900">
                                <span>{v.model}</span>
                                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-red-700 border border-red-200">
                                  {v.licensePlate}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center justify-between text-slate-600">
                                <span>Khách: {v.renterName ?? '—'}</span>
                                <span className="font-semibold text-red-600 flex items-center gap-1">
                                  <AlertCircle className="h-3 w-3" />
                                  Trễ {duration.label}
                                </span>
                              </div>
                              {v.renterPhone && (
                                <div className="mt-1.5 pt-1 border-t border-red-100 flex justify-end">
                                  <a
                                    href={`tel:${v.renterPhone}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-[11px] font-semibold text-emerald-700 hover:underline"
                                  >
                                    Gọi: {v.renterPhone}
                                  </a>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {user && (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 transition-colors hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-bold text-white shadow-[0_4px_12px_-4px_rgba(37,99,235,0.6)]',
                    AVATAR_COLORS[user.roleName],
                  )}
                  aria-hidden="true"
                >
                  {getInitials(user.fullName)}
                </span>
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block whitespace-nowrap text-sm font-bold text-slate-900">{user.fullName}</span>
                  <span className="block text-xs text-slate-500">{ROLE_LABELS[user.roleName]}</span>
                </span>
                <ChevronDown className="ml-1 hidden h-4 w-4 text-slate-700 sm:block" strokeWidth={2.5} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>
                  <span className="block font-medium">{user.fullName}</span>
                  <span className="block text-xs text-muted-foreground">{user.email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={handleLogout}>
                  <LogOut />
                  Đăng xuất
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {navItems.length > 0 && (
            <button
              type="button"
              onClick={() => setIsMobileNavOpen((open) => !open)}
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
              aria-label={isMobileNavOpen ? 'Đóng menu' : 'Mở menu'}
              aria-expanded={isMobileNavOpen}
            >
              {isMobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          )}
        </div>
      </div>

      {isMobileNavOpen && (
        <nav className="flex flex-col gap-1 border-t border-slate-100 px-4 py-3 lg:hidden" aria-label="Điều hướng chính">
          {navItems.map(({ to, label, icon: Icon, end, disabled }) =>
            disabled ? (
              <span
                key={to}
                className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-400"
                aria-disabled="true"
              >
                <Icon className="h-4 w-4" />
                {label}
              </span>
            ) : (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setIsMobileNavOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold',
                    isActive ? 'bg-[#e4edfd] text-brand-600' : 'text-slate-700 hover:bg-slate-100',
                  )
                }
              >
                <Icon className="h-4 w-4" />
                {label}
              </NavLink>
            ),
          )}
        </nav>
      )}
    </header>
  )
}
