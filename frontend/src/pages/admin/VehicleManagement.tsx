import {
  AlertCircle,
  CalendarClock,
  Car,
  History,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { PAGE_PRIMARY_ACTION_CLASS, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { VEHICLE_CARD_ACTION_CLASS, VehicleCard } from '@/components/vehicle/VehicleCard'
import { VehicleGridSkeleton } from '@/components/vehicle/VehicleGridSkeleton'
import { VehicleStatusTabs } from '@/components/vehicle/VehicleStatusTabs'
import { VEHICLE_STATUS_META } from '@/components/vehicle/vehicleStatus'
import { useAdminVehicles } from '@/hooks/useAdminVehicles'
import { getDueState } from '@/lib/format'
import { invalidateAngle1Fallback } from '@/lib/vehicleFallbackImage'
import { cn } from '@/lib/utils'
import { ExtendBookingDialog } from '@/pages/staff/dashboard/ExtendBookingDialog'
import type { UUID, VehicleResponse, VehicleStatus } from '@/types'
import { DeleteVehicleDialog } from './vehicles/DeleteVehicleDialog'
import { plateSearchKey } from './vehicles/licensePlate'
import { VehicleFormSheet } from './vehicles/VehicleFormSheet'
import type { AdminVehiclesLocationState } from './vehicles/vehicleLocationState'

interface FormState {
  open: boolean
  /** Vehicle being edited, `null` when adding. Kept while closing so the title doesn't flip mid-animation. */
  vehicle: VehicleResponse | null
}

/** Case- and diacritic-insensitive, so "hoa" matches "Lê Thị Hòa". */
function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').toLowerCase().trim()
}

/** `plateKey` = letters/digits of the query, so "92a11234" also finds "92A-112.34". */
function matchesSearch(vehicle: VehicleResponse, query: string, plateKey: string): boolean {
  if (!query) return true
  if (plateKey && plateSearchKey(vehicle.licensePlate).includes(plateKey)) return true
  return [vehicle.model, vehicle.licensePlate, vehicle.renterName ?? ''].some((field) =>
    normalizeSearch(field).includes(query),
  )
}

function getInitialStatus(state: AdminVehiclesLocationState | null): VehicleStatus {
  if (state?.maintenanceCompleted) return 'AVAILABLE'
  return state?.tab ?? 'AVAILABLE'
}

export default function VehicleManagement() {
  const location = useLocation()
  const navigate = useNavigate()
  const locationState = location.state as AdminVehiclesLocationState | null
  const maintenanceCompleted = locationState?.maintenanceCompleted

  const { vehicles, isLoading, error, refetch } = useAdminVehicles()

  const [status, setStatus] = useState<VehicleStatus>(() => getInitialStatus(locationState))
  const [search, setSearch] = useState('')
  const [rentedFilter, setRentedFilter] = useState<'all' | 'overdue'>('all')
  const [extendTarget, setExtendTarget] = useState<VehicleResponse | null>(null)
  const [formState, setFormState] = useState<FormState>({ open: false, vehicle: null })
  const [deleteTarget, setDeleteTarget] = useState<VehicleResponse | null>(null)

  useEffect(() => {
    if (!maintenanceCompleted) return
    const { model, licensePlate, notesSaved } = maintenanceCompleted
    const id = `maintenance-done-${licensePlate}`
    if (notesSaved === false) {
      toast.success('Đã đưa xe về Sẵn sàng (không có lượt thuê để lưu ghi chú)', {
        id,
        description: `${model} · ${licensePlate}`,
      })
    } else {
      toast.success('Đã hoàn tất bảo trì', {
        id,
        description: `${model} · ${licensePlate} đã về tab Sẵn sàng.`,
      })
    }
    navigate(location.pathname, { replace: true, state: null })
  }, [maintenanceCompleted, navigate, location.pathname])

  /** Instant feedback only (non-deleted vehicles, plates compared without separators); the backend has the final say. */
  const isPlateTaken = useCallback(
    (plate: string, exceptVehicleId?: UUID) => {
      const key = plateSearchKey(plate)
      return vehicles.some(
        (vehicle) => vehicle.vehicleId !== exceptVehicleId && plateSearchKey(vehicle.licensePlate) === key,
      )
    },
    [vehicles],
  )

  const query = normalizeSearch(search)
  const plateKey = plateSearchKey(search)
  const filtered = useMemo(
    () => vehicles.filter((vehicle) => matchesSearch(vehicle, query, plateKey)),
    [vehicles, query, plateKey],
  )
  const counts = useMemo(() => {
    const result: Record<VehicleStatus, number> = { AVAILABLE: 0, RENTED: 0, MAINTENANCE: 0 }
    filtered.forEach((vehicle) => {
      result[vehicle.status] += 1
    })
    return result
  }, [filtered])

  function closeForm() {
    setFormState((prev) => ({ ...prev, open: false }))
  }

  function handleSaved(saved: VehicleResponse) {
    invalidateAngle1Fallback(saved.vehicleId)
    if (formState.vehicle) {
      toast.success('Đã lưu thay đổi', { description: `${saved.model} · ${saved.licensePlate}` })
    } else {
      setStatus('AVAILABLE')
      setSearch('')
      toast.success('Đã thêm xe mới', { description: `${saved.model} · ${saved.licensePlate} ở tab Sẵn sàng.` })
    }
    closeForm()
    refetch()
  }

  function handleDeleted(deleted: VehicleResponse) {
    toast.success('Đã xóa phương tiện', { description: `${deleted.model} · ${deleted.licensePlate}` })
    setDeleteTarget(null)
    refetch()
  }

  function renderTab(tabStatus: VehicleStatus) {
    if (isLoading) return <VehicleGridSkeleton hasAction={tabStatus === 'MAINTENANCE'} />

    if (error && vehicles.length === 0) {
      return (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <AlertCircle className="h-6 w-6 text-destructive" />
          <p className="text-sm text-muted-foreground">Không tải được danh sách xe: {error}</p>
          <Button variant="secondary" size="sm" onClick={refetch}>
            <RotateCw />
            Thử lại
          </Button>
        </div>
      )
    }

    const tabVehicles = filtered.filter((vehicle) => vehicle.status === tabStatus)
    if (tabVehicles.length === 0) {
      return (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {query
            ? `Không có xe nào khớp “${search.trim()}”.`
            : `Chưa có xe nào ở trạng thái ${VEHICLE_STATUS_META[tabStatus].label}.`}
        </p>
      )
    }

    const overdueCount = tabStatus === 'RENTED'
      ? tabVehicles.filter((v) => getDueState(v.expectedReturnAt) === 'overdue').length
      : 0
    const displayVehicles = tabStatus === 'RENTED' && rentedFilter === 'overdue'
      ? tabVehicles.filter((v) => getDueState(v.expectedReturnAt) === 'overdue')
      : tabVehicles

    return (
      <div className="space-y-4">
        {tabStatus === 'RENTED' && (
          <div className="flex items-center gap-2">
            <Button
              variant={rentedFilter === 'all' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setRentedFilter('all')}
              className="rounded-full text-xs"
            >
              Tất cả ({tabVehicles.length})
            </Button>
            <Button
              variant={rentedFilter === 'overdue' ? 'destructive' : 'secondary'}
              size="sm"
              onClick={() => setRentedFilter('overdue')}
              className={cn(
                'rounded-full text-xs gap-1.5',
                rentedFilter !== 'overdue' && overdueCount > 0 && 'border-red-200 text-red-600 hover:bg-red-50',
              )}
            >
              Quá hạn ({overdueCount})
            </Button>
          </div>
        )}

        {displayVehicles.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {rentedFilter === 'overdue'
              ? 'Không có xe nào đang quá hạn trả.'
              : `Không có xe nào khớp “${search.trim()}”.`}
          </p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {displayVehicles.map((vehicle) => (
              <VehicleCard
                key={vehicle.vehicleId}
                vehicle={vehicle}
                showMaintenanceSummary
                menu={
                  <VehicleActionsMenu
                    vehicle={vehicle}
                    onEdit={() => setFormState({ open: true, vehicle })}
                    onDelete={() => setDeleteTarget(vehicle)}
                    onExtend={() => setExtendTarget(vehicle)}
                  />
                }
                actions={vehicle.status === 'MAINTENANCE' ? <AdminCardAction vehicle={vehicle} /> : null}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="space-y-7">
      <PageHeader
        icon={Car}
        title="Quản lý xe"
        description="Quản lý danh sách xe và theo dõi trạng thái phương tiện."
        actions={
          <>
            <div className="relative sm:w-[340px] xl:w-[370px]">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" />
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm tên xe, biển số, tên khách..."
                className="h-11 rounded-xl border-slate-200 bg-white pl-10 text-[14px] placeholder:text-slate-500"
                aria-label="Tìm xe"
              />
            </div>
            <Button className={PAGE_PRIMARY_ACTION_CLASS} onClick={() => setFormState({ open: true, vehicle: null })}>
              <Plus />
              Thêm xe
            </Button>
          </>
        }
      />

      {error && vehicles.length > 0 && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
          <p className="flex-1">Không làm mới được danh sách xe: {error}</p>
          <Button variant="ghost" size="sm" className="text-red-700 hover:bg-red-100" onClick={refetch}>
            <RotateCw />
            Thử lại
          </Button>
        </div>
      )}

      <VehicleStatusTabs value={status} onValueChange={setStatus} counts={isLoading ? undefined : counts}>
        {renderTab}
      </VehicleStatusTabs>

      <VehicleFormSheet
        open={formState.open}
        onOpenChange={(open) => !open && closeForm()}
        vehicle={formState.vehicle}
        isPlateTaken={isPlateTaken}
        onSaved={handleSaved}
      />

      <DeleteVehicleDialog
        vehicle={deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onDeleted={handleDeleted}
      />

      <ExtendBookingDialog
        open={Boolean(extendTarget)}
        onOpenChange={(open) => !open && setExtendTarget(null)}
        vehicle={extendTarget}
        onExtended={refetch}
      />
    </section>
  )
}

interface VehicleActionsMenuProps {
  vehicle: VehicleResponse
  onEdit: () => void
  onDelete: () => void
  onExtend?: () => void
}

function VehicleActionsMenu({ vehicle, onEdit, onDelete, onExtend }: VehicleActionsMenuProps) {
  return (
    // Non-modal so opening the Sheet/AlertDialog from an item doesn't fight over focus and pointer events.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="icon"
          className="h-8 w-8 rounded-lg border-white/80 bg-white/95 text-slate-700 shadow-sm hover:bg-white"
          aria-label={`Thao tác cho ${vehicle.model}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil />
          Sửa thông tin xe
        </DropdownMenuItem>
        {vehicle.status === 'RENTED' && onExtend && (
          <DropdownMenuItem onSelect={onExtend}>
            <CalendarClock />
            Gia hạn thuê xe
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled>
          <History />
          Lịch sử thuê xe
          <span className="ml-auto rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            Sắp có
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          <Trash2 />
          Xóa phương tiện
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function AdminCardAction({ vehicle }: { vehicle: VehicleResponse }) {
  if (vehicle.status === 'MAINTENANCE') {
    return (
      <Button
        asChild
        variant="soft"
        className={cn(
          VEHICLE_CARD_ACTION_CLASS,
          'border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
        )}
      >
        <Link to={`/admin/maintenance/${vehicle.vehicleId}`}>
          <Wrench />
          Nghiệm thu bảo trì
        </Link>
      </Button>
    )
  }

  return null
}
