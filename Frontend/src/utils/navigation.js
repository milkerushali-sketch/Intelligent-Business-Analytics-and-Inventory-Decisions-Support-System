import {
  BarChart3,
  Bot,
  LayoutDashboard,
  Package,
  Settings,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react'

export const NAV_ITEMS = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Inventory', to: '/inventory', icon: Package },
  { label: 'Sales', to: '/sales', icon: ShoppingCart },
  { label: 'Analytics', to: '/analytics', icon: BarChart3 },
  { label: 'Demand Forecasting', to: '/forecasting', icon: TrendingUp },
  { label: 'AI Business Assistant', to: '/ai-assistant', icon: Bot },
  { label: 'Settings', to: '/settings', icon: Settings },
]

export const MODULE_PAGES = [
  {
    path: 'inventory',
    title: 'Inventory',
    description:
      'A clear view of products and stock movement, designed to support confident replenishment decisions.',
    icon: Package,
  },
  {
    path: 'sales',
    title: 'Sales',
    description:
      'A dedicated workspace for sales records and the activity that shapes your business.',
    icon: ShoppingCart,
  },
  {
    path: 'analytics',
    title: 'Analytics',
    description:
      'Explore verified sales, product performance, inventory health, and stock movement for your business.',
    icon: BarChart3,
  },
  {
    path: 'forecasting',
    title: 'Demand Forecasting',
    description:
      'Data-driven product demand forecasts, model evaluations, and inventory recommendations.',
    icon: TrendingUp,
  },
  {
    path: 'ai-assistant',
    title: 'AI Business Assistant',
    description:
      'Ask questions grounded in your authorized inventory, sales, and forecast data.',
    icon: Bot,
  },
  {
    path: 'settings',
    title: 'Settings',
    description:
      'Manage workspace appearance and local display preferences.',
    icon: Settings,
  },
]
