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
      'A future home for business performance insights and useful, decision-ready reporting.',
    icon: BarChart3,
  },
  {
    path: 'forecasting',
    title: 'Demand Forecasting',
    description:
      'A planned workspace for demand outlooks and inventory planning support.',
    icon: TrendingUp,
  },
  {
    path: 'ai-assistant',
    title: 'AI Business Assistant',
    description:
      'A planned assistant experience for exploring business questions and operational context.',
    icon: Bot,
  },
  {
    path: 'settings',
    title: 'Settings',
    description:
      'Workspace preferences and account configuration will be organized here in a later stage.',
    icon: Settings,
  },
]
