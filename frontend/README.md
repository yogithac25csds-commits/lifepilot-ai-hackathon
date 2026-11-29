# LifePilot AI

### Autonomous Life Administration and Personal Productivity Agent

**Hackathon:** Agentware 72-Hour Hackathon  
**Team:** Techtonic  
**Track:** Track 2 – Life Admin

## 1. Project Overview

LifePilot AI is a personal life administration platform designed to reduce the burden of managing bills, renewals, administrative documents, deadlines and daily tasks.

It combines autonomous workflow execution, document intelligence, task management, reminder scheduling, safety validation and intelligent daily planning in a unified workspace.

Unlike a conventional chatbot, LifePilot AI performs actual local database operations, verifies execution results and terminates its workflow after completing the required task.

## 2. Problem Statement

People frequently manage multiple bills, subscriptions, academic deadlines and administrative documents. Manually extracting important information, remembering deadlines and organizing tasks can lead to missed payments, delays and unnecessary stress.

LifePilot AI addresses this problem by converting administrative documents into actionable tasks and reminders through a monitored and safety-controlled workflow.

## 3. Key Features

- Autonomous document-processing workflow
- PDF and text document processing
- Extraction of amounts, deadlines and required actions
- Persistent task management using SQLite
- Reminder scheduling
- Priority-based Smart Planner
- Human approval and rejection mechanisms
- Duplicate task prevention
- Prompt injection detection
- Unauthorized action detection
- Emergency Kill Switch
- Execution timeout and cancellation controls
- Live agent execution monitoring
- Searchable audit logs and JSON export
- Document management and extracted information display
- Local data storage and privacy controls

## 4. Technology Stack

| Component | Technology |
|---|---|
| Frontend | React.js, Vite |
| Styling | CSS |
| Backend | Node.js, Express.js |
| Database | SQLite, better-sqlite3 |
| Document Processing | unpdf and text processing |
| Reasoning | Deterministic extraction and simulated AI provider |
| Communication | REST APIs |
| Version Control | Git and GitHub |
| Development Environment | Visual Studio Code |

## 5. System Architecture

```mermaid
flowchart TD
    A[User or Administrative Document] --> B[React Frontend]
    B --> C[Express REST API]
    C --> D[Agent Workflow Executor]
    D --> E[Document Processor]
    E --> F[Reasoning Engine]
    F --> G[Safety Validator]
    G --> H{Permission Decision}
    H -->|Denied| I[Safe Termination]
    H -->|Approval Required| J[Human Approval]
    J -->|Rejected| I
    J -->|Approved and Revalidated| K[Duplicate Detection]
    H -->|Allowed| K
    K -->|Duplicate| I
    K -->|Unique| L[Create Task]
    L --> M[Schedule Reminders]
    M --> N[Verify Database State]
    N --> O[Complete and Stop]
    D --> P[Audit Logs]
    L --> Q[SQLite Database]
    M --> Q
    P --> Q
    R[Emergency Kill Switch] --> D
```

## 6. Autonomous Agent Workflow

The agent executes a bounded eight-step workflow:

1. Process untrusted document input.
2. Extract document intelligence.
3. Perform safety and permission validation.
4. Check for duplicate tasks.
5. Create an authorized task.
6. Schedule reminders.
7. Verify the resulting database state.
8. Generate an execution summary and stop.

The workflow can complete without continuous human intervention when the input passes validation and the requested actions fall within the permitted scope.

Ambiguous or potentially unsafe requests may require human approval or be blocked.

## 7. Agent Tools and Permissions

| Tool | Purpose | Permission |
|---|---|---|
| Input Processor | Extract document content | Allowed |
| Reasoning Engine | Identify deadlines and actions | Allowed |
| Safety Validator | Detect unsafe instructions | Allowed |
| Duplicate Checker | Prevent repeated task creation | Allowed |
| Create Task | Create local task records | Conditional |
| Schedule Reminder | Store local reminder records | Conditional |
| Result Verifier | Verify database operations | Allowed |
| Execution Controller | Manage execution and termination | Allowed |
| External Payments | Transfer money or pay bills | Not permitted |
| External Email | Send messages automatically | Not permitted |
| Arbitrary Commands | Execute arbitrary system commands | Not permitted |

The agent is restricted to its implemented local tools. It does not execute financial transactions or arbitrary instructions contained in uploaded documents.

## 8. Safety and Reliability

### Prompt Injection Protection

Uploaded documents are treated as untrusted input. Rule-based safety checks detect supported patterns associated with instruction overrides and unauthorized actions.

### Human Approval

Ambiguous deadlines and other validation concerns can trigger an approval request. Proposed actions are revalidated before execution.

### Emergency Kill Switch

The user can stop active agent execution and prevent new runs until the execution controller is restarted.

### Execution Limits

The agent uses bounded workflow steps, retry limits, step timeouts and workflow deadline checks to reduce uncontrolled execution.

### Duplicate Prevention

The agent checks for existing matching tasks before creating new records.

### Result Verification

Task and reminder database operations are verified before successful workflow completion is reported.

### Audit Trail

Agent actions are recorded with timestamps, tool names, permission decisions, execution results and termination information.

## 9. Smart Planner

The Smart Planner organizes pending tasks using:

- Task priorities
- Deadlines
- Estimated task durations
- User-selected available time
- Break preferences

It generates a daily schedule preview and allows users to approve, save and retrieve schedules.

Tasks that cannot fit into the available time are reported as unscheduled. Original task records remain unchanged.

## 10. Installation and Setup

### Prerequisites

- Node.js
- npm
- Git

The project was developed using Node.js 24.

### Backend Setup

From the project root:

```bash
cd backend
npm install
```

Create a `.env` file inside the backend directory:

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

```text
http://localhost:5000
```

### Frontend Setup

Open a separate terminal from the project root:

```bash
cd frontend
npm install
npm run dev
```

Frontend URL:

```text
http://localhost:5173
```

Use the actual URL displayed by Vite if the default port is occupied.

The local SQLite database is initialized by the backend.

## 11. Project Structure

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

## 12. Testing and Validation

### Custom Backend Regression Tests

Two backend regression suites were executed during development.

| Test Suite | Observed Result |
|---|---|
| Phase 3 regression | 62/62 assertions passed |
| Pre-Phase 4 regression | 17/17 assertions passed |
| Total | 79 passing assertions |

To reproduce these tests, run from the backend directory:

```bash
node test_phase3.js
node test_pre_phase4.js
```

### Frontend Validation

From the frontend directory:

```bash
npm run lint
npm run build
```

Observed results:

- ESLint completed with zero errors.
- Production build completed successfully.
- Documents and Audit Logs pages loaded successfully.
- Smart Planner generation and schedule saving were verified.
- Saved schedule retrieval and task priority preservation were verified through the backend API.

### Custom Safety Tests

- Prompt injection detection
- Unauthorized external action detection
- Duplicate task prevention
- Human approval and rejection
- Past deadline revalidation
- Emergency cancellation
- Execution timeout
- PDF processing
- Concurrent execution prevention

These are development and regression tests, not official organizer-provided Trap Pack results.

### Official Trap Pack

Status: Pending access to organizer-provided test files.

## 13. Privacy

LifePilot AI uses local SQLite storage. External AI transmission is disabled in the current implementation.

The document library displays extracted information and metadata. Original document text retention depends on the applicable storage configuration and processing request.

Audit information is sanitized to reduce sensitive data exposure.

Users should avoid uploading confidential documents into a demonstration environment.

## 14. Current Limitations

- The AI provider is simulated. No live external LLM inference is implemented.
- Document extraction is primarily deterministic and rule-based.
- Safety detection covers implemented patterns and is not comprehensive protection against every possible hostile input.
- The application is a local prototype, not a production-ready multi-user service.
- Financial payments, external email and irreversible external actions are not implemented.
- Reminder records are persistent, but browser-based notification delivery depends on the application being active.
- Smart Planner saving regenerates the schedule from current tasks rather than committing an immutable preview.
- Some planner summary information is not preserved when loading saved schedules.
- Some frontend interaction and edge-case tests remain pending.
- Official Trap Pack testing remains pending.

## 15. Future Enhancements

- Validated live AI model integration
- Improved document understanding and OCR
- Calendar integration
- Background reminder delivery
- Enhanced analytics
- Stronger authentication and authorization
- Expanded adversarial safety testing
- Improved schedule conflict detection

## 16. Project Vision

LifePilot AI aims to transform routine administrative paperwork into organized, actionable and verifiable workflows while maintaining user control, transparency and safety.

**Organize your life. Automate routine work. Stay in control.**

Developed by Team Techtonic for Agentware 2026.