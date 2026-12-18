import { describe, it, expect } from 'vitest'
import { hasRoutePermission } from '../routePermissions'

const as = (...permissions) => ({ permissions })

describe('hasRoutePermission', () => {
  it('子頁沿用上層路徑的權限', () => {
    expect(hasRoutePermission(as(), '/users/create')).toBe(false)
    expect(hasRoutePermission(as(), '/users/5/edit')).toBe(false)
    expect(hasRoutePermission(as(), '/roles/3/edit')).toBe(false)
    expect(hasRoutePermission(as('user.view'), '/users/5/edit')).toBe(true)
    expect(hasRoutePermission(as('role.view'), '/roles/create')).toBe(true)
  })

  it('取最長的上層路徑：表單設定與檔期明細不落到 /sales-forecast', () => {
    expect(hasRoutePermission(as('sales_forecast_config.view'), '/sales-forecast/config/7')).toBe(true)
    expect(hasRoutePermission(as('sales_forecast_config.view'), '/sales-forecast/period/7')).toBe(true)
    expect(hasRoutePermission(as('sales_forecast.update_after_closed'), '/sales-forecast/period/7')).toBe(false)
  })

  it('完全相同的路徑優先、結尾斜線視同相同', () => {
    expect(hasRoutePermission(as('material_demand.view'), '/material-demand/form')).toBe(true)
    expect(hasRoutePermission(as('production_plan.view'), '/production-plan/')).toBe(true)
  })

  it('未列管的路徑不擋', () => {
    expect(hasRoutePermission(as(), '/')).toBe(true)
    expect(hasRoutePermission(as(), '/semi-product')).toBe(true)
  })
})
