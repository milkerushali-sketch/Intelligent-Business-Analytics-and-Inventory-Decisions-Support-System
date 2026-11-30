import EmptyState from '../components/common/EmptyState.jsx'
import PageHeader from '../components/common/PageHeader.jsx'

function ModulePage({ page }) {
  const { title, description, icon: Icon } = page

  return (
    <div className="space-y-6">
      <PageHeader
        description={description}
        icon={Icon}
        title={title}
      />
      <EmptyState
        description={`The ${title.toLowerCase()} experience is planned for a later development stage. This space will be ready when its functionality is introduced.`}
        icon={Icon}
        title={`${title} is on the roadmap`}
      />
    </div>
  )
}

export default ModulePage
