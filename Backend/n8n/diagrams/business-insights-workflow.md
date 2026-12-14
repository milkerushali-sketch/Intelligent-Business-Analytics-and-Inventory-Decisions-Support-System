# Authorized business insights workflow

```mermaid
flowchart LR
    A[Authenticated webhook] --> B[Validate question and history]
    B --> C{Input valid?}
    C -- No --> D[HTTP 400: reject]
    C -- Yes --> E[GET scoped backend context]
    E --> F{Context valid?}
    F -- No --> G[HTTP 502: safe failure]
    F -- Yes --> H[Summarize inventory alerts]
    H --> I{Low/out of stock?}
    I -- Yes --> J[Mark attention required]
    I -- No --> K[Mark no active alerts]
    J --> L[Prepare existing assistant request]
    K --> L
    L --> M[POST existing backend assistant]
    M --> N[Gemini primary; Watsonx fallback]
    N --> O{Generation succeeded?}
    O -- Yes --> P[Return answer and conditional alert status]
    O -- No --> Q[HTTP 502: safe failure status]
```

The backend scopes both service-token endpoints to
`N8N_AUTOMATION_BUSINESS_ID`. The workflow never accepts a business identifier
from its caller. The backend assistant endpoint performs the provider selection
and AI generation; the workflow only retrieves authorized context and handles
the result.
