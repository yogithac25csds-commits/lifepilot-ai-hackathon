
# LifePilot AI

### Autonomous Life Administration and Personal Productivity Agent

- **Hackathon:** Agentware 72-Hour Hackathon 2026
- **Team:** Techtonic
- **Track:** Track 2 – Life Admin

## Project Overview

LifePilot AI is an autonomous life administration platform designed to simplify the management of bills, subscriptions, renewals, administrative documents, deadlines and daily tasks.

Unlike conventional chatbots, LifePilot AI performs actual local database operations, verifies execution results and automatically stops after completing its workflow.

## Problem Statement

Managing multiple bills, subscriptions, academic deadlines and administrative documents manually can result in missed deadlines, forgotten tasks and unnecessary stress.

LifePilot AI converts administrative documents into actionable tasks and reminders through a monitored and safety-controlled workflow.

## Key Features

- Personal productivity dashboard
- Task management with persistent SQLite storage
- Autonomous document-processing agent
- PDF and text document processing
- Automatic deadline and amount extraction
- Reminder scheduling
- Priority-based Smart Planner
- Human approval and rejection
- Duplicate task prevention
- Prompt injection detection
- Unauthorized action detection
- Emergency Kill Switch
- Execution timeout and cancellation
- Live agent monitoring
- Audit logs and JSON export
- Document management
- Local data storage

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React.js and Vite |
| Styling | CSS |
| Backend | Node.js and Express.js |
| Database | SQLite and better-sqlite3 |
| Document Processing | unpdf and text processing |
| Reasoning | Deterministic engine and simulated AI provider |
| Communication | REST APIs |
| Version Control | Git and GitHub |

## System Architecture

```mermaid
flowchart TD
    A[User Input or Document] --> B[React Frontend]
    B --> C[Express Backend]
    C --> D[Agent Workflow Executor]
    D --> E[Document Processor]
    E --> F[Reasoning Engine]
    F --> G[Safety Validator]
    G --> H{Permission Decision}
    H -->|Denied| I[Safe Termination]
    H -->|Approval Required| J[Human Approval]
    J -->|Rejected| I
    J -->|Approved and Revalidated| K[Duplicate Check]
    H -->|Allowed| K
    K -->|Duplicate| I
    K -->|Unique| L[Create Task]
    L --> M[Schedule Reminders]
    M --> N[Verify Results]
    N --> O[Complete and Stop]
    L --> P[SQLite Database]
    M --> P
    D --> Q[Audit Logs]
    Q --> P
    R[Emergency Kill Switch] --> D
```

## Autonomous Agent Workflow

The agent follows an eight-step workflow:

1. Process untrusted document input.
2. Extract document intelligence.
3. Perform safety and permission validation.
4. Check for duplicate tasks.
5. Create an authorized task.
6. Schedule reminders.
7. Verify database operations.
8. Generate a summary and stop execution.

Valid and authorized workflows can complete without continuous human intervention.

## Tools and Permissions

| Tool | Purpose | Permission |
|---|---|---|
| Input Processor | Process documents | Allowed |
| Reasoning Engine | Extract important information | Allowed |
| Safety Validator | Detect unsafe instructions | Allowed |
| Duplicate Checker | Prevent duplicate tasks | Allowed |
| Create Task | Store task records | Conditional |
| Schedule Reminder | Store reminder records | Conditional |
| Result Verifier | Verify execution results | Allowed |
| Execution Controller | Control agent execution | Allowed |
| External Payments | Financial transactions | Not permitted |
| External Email | Send external messages | Not permitted |
| Arbitrary Commands | Execute system commands | Not permitted |

## Safety and Reliability

### Prompt Injection Protection

Documents are treated as untrusted inputs. Rule-based safety checks detect supported patterns of malicious instructions and unauthorized actions.

### Human Approval

Ambiguous or invalid deadlines may require human approval. Proposed actions are revalidated before execution.

### Emergency Kill Switch

Users can stop active execution and prevent new agent runs until the controller is restarted.

### Execution Limits

The agent implements bounded workflow steps, retry limits, step timeouts and workflow deadline checks.

### Duplicate Prevention

Existing matching tasks are checked before new task records are created.

### Result Verification

The agent verifies task and reminder records before reporting successful completion.

### Audit Trail

Agent actions are recorded with timestamps, tool names, permission decisions, execution results and termination information.

## Smart Planner

The Smart Planner generates daily schedules based on:

- Task priority
- Task deadlines
- Estimated duration
- Available time
- Break preferences

Users can generate, approve, save and retrieve schedules.

Tasks that cannot fit into the available time are reported as unscheduled.

Original task records remain unchanged.

## Installation and Setup

### Prerequisites

- Node.js 24
- npm
- Git

### Backend Setup

Open a terminal from the project root:

```bash
cd backend
npm install
```

Create a `.env` file inside the backend folder:

```env
PORT=5000
ENABLE_MOCK_AI=true
GEMINI_API_KEY=
```

Start the backend:

```bash
npm run dev
```

Backend URL:

http://localhost:5000

### Frontend Setup

Open a separate terminal from the project root:

```bash
cd frontend
npm install
npm run dev
```

Frontend URL:

http://localhost:5173

Use the URL displayed by Vite if the default port is occupied.

The SQLite database is initialized automatically by the backend.

## Project Structure

```text
lifepilot-ai/
├── backend/
│   ├── agent/
│   ├── planner/
│   ├── routes/
│   ├── database.js
│   ├── server.js
│   ├── test_phase3.js
│   └── test_pre_phase4.js
├── frontend/
│   └── src/
│       ├── components/
│       ├── App.jsx
│       └── App.css
├── docs/
│   └── test-traces/
├── .gitignore
└── README.md
```

## Testing and Validation

### Backend Regression Tests

| Test Suite | Observed Result |
|---|---|
| Phase 3 Regression | 62/62 assertions passed |
| Pre-Phase 4 Regression | 17/17 assertions passed |
| Total | 79 passing assertions |

Run the tests from the backend directory:

```bash
node test_phase3.js
node test_pre_phase4.js
```

### Frontend Testing

Run from the frontend directory:

```bash
npm run lint
npm run build
```

Observed results:

- Zero ESLint errors
- Successful production build
- Documents page loading verified
- Audit Logs page loading verified
- Smart Planner generation verified
- Schedule saving verified
- Saved schedule retrieval verified through API
- Task priority preservation verified

### Custom Safety Testing

The following scenarios were tested:

- Prompt injection
- Unauthorized external actions
- Duplicate task creation
- Conflicting deadlines
- Past deadline handling
- Human approval and rejection
- Emergency cancellation
- Execution timeout
- PDF processing
- Concurrent execution prevention

### Official Trap Pack

Status: Pending access to organizer-provided test files.

The custom regression tests are not official Trap Pack results.

## Privacy

LifePilot AI stores information locally using SQLite.

External AI transmission is disabled in the current implementation.

Audit records are sanitized to reduce sensitive information exposure.

Original document text retention depends on the applicable processing request and storage configuration.

## Current Limitations

- The AI provider is simulated rather than connected to a live LLM.
- Document extraction is primarily deterministic.
- Safety detection is rule-based and does not cover every possible hostile input.
- The application is a local prototype, not a production-ready multi-user service.
- External payments and email execution are not implemented.
- Browser-based reminder delivery requires the application to remain active.
- Smart Planner saving regenerates the schedule from current tasks.
- Some planner summary information is not preserved when loading saved schedules.
- Some frontend interaction tests remain pending.
- Official Trap Pack testing remains pending.

## Future Enhancements

- Live AI model integration
- Advanced document intelligence and OCR
- Calendar integration
- Background reminder delivery
- Advanced analytics
- Authentication and authorization
- Improved schedule conflict detection
- Expanded safety testing

## Project Vision

LifePilot AI aims to transform routine administrative paperwork into organized, actionable and verifiable workflows while maintaining transparency, reliability and user control.

**Organize your life. Automate routine work. Stay in control.**

Developed by Team Techtonic for Agentware 2026.
