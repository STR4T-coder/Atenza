# Registration Data Flow

This diagram reflects the current implementation.

Registration does not create a Supabase Auth user. The application stores the account in the `users` table in PostgreSQL. When `DATABASE_URL` points to Supabase, that PostgreSQL database is hosted by Supabase. Supabase Auth is used separately for password recovery and password-change confirmation.

## Flowchart

```mermaid
flowchart TD
    A[Student opens /register] --> B[register.html form]
    B -->|POST form fields and optional photo| C[Flask register route]

    C --> D{Required fields present?}
    D -->|No| E[Flash validation error]
    E --> B
    D -->|Yes| F{Password matches confirmation?}
    F -->|No| E
    F -->|Yes| G{Student ID is 7 digits?}
    G -->|No| E
    G -->|Yes| H{Year and section are valid?}
    H -->|No| E
    H -->|Yes| I{Student ID already exists?}
    I -->|Yes| J[Flash duplicate-account error]
    J --> B
    I -->|No| K[Read optional photo]
    K --> L[Convert photo to base64 data URI]
    L --> M[SHA-256 hash password]
    M --> N[Open PostgreSQL connection using DATABASE_URL]
    N --> O[INSERT users row]
    O --> P[COMMIT transaction]
    P --> Q[INSERT audit_logs row]
    Q --> R[Redirect to /login]

    N -.-> S[(Supabase-hosted PostgreSQL)]
    O -.-> S
    P -.-> S
    Q -.-> S

    R --> T[Student logs in with Student ID and password]
    T --> U[Flask hashes submitted password]
    U --> V[Compare with users.password_hash]
    V -->|Match| W[Create Flask session]
    V -->|No match| X[Show login error]

    Y[Later: password recovery or change confirmation] --> Z[Supabase Auth email link]
    Z --> AA[Supabase Auth validates email session]
    AA --> AB[Flask synchronizes users.password_hash]
```

## Data Mapping

| Registration input | Processing | Database destination |
|---|---|---|
| Student ID | Trimmed and validated as 7 digits | `users.student_id` |
| First name | Trimmed | `users.first_name` |
| Last name | Trimmed | `users.last_name` |
| Middle initial | Trimmed and uppercased | `users.middle_initial` |
| Section | Trimmed and uppercased; checked against year | `users.section` |
| Year level | Checked against four allowed values | `users.year_level` |
| Gender | Trimmed | `users.gender` |
| Date of birth | Trimmed | `users.date_of_birth` |
| Email | Trimmed | `users.email` |
| Contact | Trimmed | `users.contact` |
| Photo | Read, base64 encoded, prefixed with MIME type | `users.photo` |
| Password | SHA-256 hashed before storage | `users.password_hash` |
| Registration state | Set to verified and active | `users.is_verified`, `users.is_active` |

## Important Boundary

`DATABASE_URL` controls the database connection. For a Supabase database, it normally points to a Supabase PostgreSQL connection string and the application uses `psycopg2` to write directly to PostgreSQL.

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` control Supabase Auth operations. They are not used by the normal registration insert in the current code.
