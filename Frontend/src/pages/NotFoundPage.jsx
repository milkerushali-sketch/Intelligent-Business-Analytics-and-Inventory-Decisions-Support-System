import { Compass } from 'lucide-react'
import Button from '../components/common/Button.jsx'
import EmptyState from '../components/common/EmptyState.jsx'
import PageHeader from '../components/common/PageHeader.jsx'

function NotFoundPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        description="The page you're looking for may have moved or is not part of this workspace."
        icon={Compass}
        title="Page not found"
      />
      <EmptyState
        description="Return to the dashboard to continue exploring the workspace."
        icon={Compass}
        title="We couldn’t find that page"
      />
      <div className="flex justify-center">
        <Button to="/dashboard" variant="secondary">
          Back to dashboard
        </Button>
      </div>
    </div>
  )
}

export default NotFoundPage
