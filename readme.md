DIGITS QR Attendance System
A complete, offline-capable QR Code Attendance Management System for organizations with 1000+ members.
==============================================================================
==============================================================================
📋 Table of Contents

System Overview
Features
User Ro
Technical Stack
Installation Guide
Default Login Credentials
System Workflow
Database Structure
API Endpoints
Deployment Guide
Troubleshooting
Future Enhancements
License
==============================================================================
==============================================================================
System Overview

# The DIGITS QR Attendance System is a comprehensive attendance management solution designed for educational institutions and organizations. It leverages QR code technology for fast, secure, and reliable attendance tracking with full offline capability and role-based access control.

==============================================================================
Key Highlights

✅ Offline-First - Works without internet connection
✅ Role-Based Access - Admin, Officers, and Students
✅ QR Code Technology - Fast and secure attendance
✅ Photo Verification - Student photos embedded in QR codes
✅ Real-Time Tracking - Instant attendance recording
✅ Audit Trail - Complete logging of all actions
✅ No External Dependencies - Self-contained SQLite database
==============================================================================
==============================================================================
Features

🔐 Authentication & User Management
Feature Description
Student Registration Register with Student ID, Personal Info, and Photo
Secure Login Student ID + Password (default: last name)
Password Management Change password in settings
Profile Management Update email and contact information
Session Management Secure session handling with timeout
Audit Logging Track all user actions (login, logout, scans, etc.)

👔 Officer Management (Admin Only)
Feature Description
Role Assignment Assign 11 different officer roles
Full Access Roles President, VP, Secretary, Treasurer, Auditor, PIO
Limited Access Roles Year Representative, Class Representative
Permission Control Granular access based on role
Role Management Add/Remove officer roles anytime

📅 Event Management
Feature Description
Event Creation Create events with custom details
AM/PM Sessions Separate morning and afternoon sessions
Time Configuration Set start and cutoff times for each session
Late Detection Automatic late marking based on cutoff times
Event Status Upcoming, Active, Completed, Cancelled
Venue & Description Add event location and details

🎫 QR Code System
Feature Description
Student QR Generation Generate event-specific QR codes
Photo Embedding Student photo embedded in QR code
Event Specific QR codes valid only for specific events
Download Save QR codes as PNG images
DIGITS Branding Maroon and Gold themed QR codes
QR Scanning Camera-based QR code scanning
Session Types AM In, AM Out, PM In, PM Out
Duplicate Prevention Prevent multiple scans for same session

📊 Attendance Tracking
Feature Description
Real-Time Recording Instant attendance recording
Status Determination Present, Late, Incomplete, Absent
Session Tracking Separate AM and PM attendance
Summary Generation Automatic attendance summary per event
Officer Tracking Records which officer scanned
Time Stamps Exact scan time recorded

📋 Dashboard & Reporting
Feature Description
Student Dashboard View stats, upcoming events, attendance history
Officer Dashboard Event management, scanning, attendance view
Admin Dashboard User statistics, officer management, event overview
Role Badges Visual role indicators
Statistics Cards Quick view of key metrics
==============================================================================
==============================================================================
User Roles & Permissions

👤 Students
✅ View Dashboard
✅ Generate QR Codes
✅ Download QR Codes
✅ View Attendance History
✅ View Upcoming Events
✅ Update Profile
✅ Change Password
❌ Cannot Scan QR Codes
❌ Cannot Create Events
❌ Cannot Manage Officers

👔 Officers - Full Access (President, VP, Secretary, Treasurer, Auditor, PIO)
✅ Scan QR Codes (All students)
✅ Manual Entry
✅ Create Events
✅ View All Attendance
✅ View Event Reports
✅ Role Badges
❌ Cannot Manage Officers
❌ Cannot Manage Users

📋 Officers - Limited Access (Year Representative, Class Representative)
✅ Scan QR Codes (Section/Year only)
✅ View Attendance (Section/Year only)
❌ Cannot Create Events
❌ Cannot View Other Sections

🛡️ Admin
✅ Full System Access
✅ Manage Users
✅ Assign/Remove Officer Roles
✅ Create/Manage Events
✅ View All Data
✅ System Statistics
✅ Audit Logs
==============================================================================
==============================================================================
Technical Stack

Backend
Technology Version Purpose
Python 3.8+ Core language
Flask 3.0.3 Web framework
SQLite3 - Database
QRCode 7.4.2 QR generation
Pillow 10.4.0 Image processing

Frontend
Technology Purpose
HTML5 Structure
CSS3 Styling
JavaScript Interactivity
HTML5 QR Code QR scanning

Dependencies
Flask==3.0.3
qrcode==7.4.2
Pillow==10.4.0
pandas==2.2.0
openpyxl==3.1.2
gunicorn==21.2.0
==============================================================================
==============================================================================
Project Structure

digits-attendance/
├── app.py # Main application
├── requirements.txt # Python dependencies
├── check_db.py # Database utility
├── data/ # Database directory
│ └── digits_attendance.db
├── static/ # Static files
│ ├── css/
│ │ └── style.css
│ ├── js/
│ │ └── script.js
│ └── img/
│ └── digits_logo.png
└── templates/ # HTML templates
├── base.html
├── index.html
├── register.html
├── login.html
├── dashboard.html
├── settings.html
├── admin.html
├── admin_officers.html
├── officer_dashboard.html
├── scan_qr.html
└── generate_qr.html
==============================================================================
==============================================================================
Default Login Credentials

Role Student ID Password
Admin ADMIN001 admin123
==============================================================================
==============================================================================
System Workflow
Complete User Flow

Detailed registration data flow: [docs/registration-data-flow.md](docs/registration-data-flow.md)

┌─────────────────────────────────────────────────────────────────────────────┐
│ COMPLETE SYSTEM FLOW                                                        │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│ 1. STUDENT REGISTRATION                                                     │
│ └── Register with photo → Login → Dashboard                                 │
│                                                                             │
│ 2. ADMIN (ADMIN001)                                                         │
│ └── Login → Admin Panel                                                     │
│ ├── Manage Officers (Assign roles)                                          │
│ ├── Create Events                                                           │
│ └── View Statistics                                                         │
│                                                                             │
│ 3. OFFICER (Assigned by Admin)                                              │
│ └── Login → Officer Dashboard                                               │
│ ├── Create Events (Full Access)                                             │
│ ├── Scan QR Codes                                                           │
│ └── Manual Entry                                                            │
│                                                                             │
│ 4. STUDENT (After Login)                                                    │
│ └── Dashboard                                                               │
│ ├── Generate QR for events                                                  │
│ ├── View attendance history                                                 │
│ └── View upcoming events                                                    │
│                                                                             │
│ 5. QR SCANNING                                                              │
│ └── Officer scans QR → Attendance recorded → Summary updated                │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
==============================================================================
==============================================================================
Attendance Status Logic

Scenario AM Status PM Status Overall
Both sessions complete on time Present Present Present
One session late Late Present Late
One session incomplete Incomplete Present Incomplete
No scans Absent Absent Absent
==============================================================================
==============================================================================
Database Structure

Tables Overview
users
├── id (PK)
├── student_id (UNIQUE)
├── last_name, first_name, middle_initial
├── section, year_level, gender
├── date_of_birth, email, contact
├── photo (Base64)
├── password_hash
├── is_verified, is_active, is_admin
└── created_at, updated_at

officer_roles
├── id (PK)
├── user_id (FK → users)
├── role (President, VP, Secretary, etc.)
├── assigned_by (FK → users)
├── assigned_at
└── is_active

events
├── id (PK)
├── event_id (UNIQUE)
├── event_name, description
├── event_date, venue
├── has_am_session, am_timein_start, am_timein_cutoff
├── am_timeout_start, am_timeout_cutoff
├── has_pm_session, pm_timein_start, pm_timein_cutoff
├── pm_timeout_start, pm_timeout_cutoff
├── created_by (FK → users)
└── status, created_at

attendance
├── id (PK)
├── record_id (UNIQUE)
├── student_id, student_name, section
├── event_id (FK → events)
├── session_type (am_in, am_out, pm_in, pm_out)
├── scan_time
├── scanned_by (FK → users)
├── status (Present, Late, Incomplete, Absent)
├── is_verified
└── created_at

attendance_summary
├── id (PK)
├── student_id, event_id
├── am_status, pm_status, overall_status
├── am_time_in, am_time_out
├── pm_time_in, pm_time_out
└── updated_at

audit_logs
├── id (PK)
├── user_id (FK → users)
├── action
├── details
├── ip_address
└── created_at
==============================================================================
==============================================================================
API Endpoints

Public Routes
Endpoint Method Description
/ GET Landing page
/register GET/POST Student registration
/login GET/POST User login
/logout GET User logout

Protected Routes (Login Required)
Endpoint Method Description
/dashboard GET User dashboard
/settings GET/POST User settings
/generate-qr GET QR generation page
/api/generate-qr POST Generate QR code
/scan-qr GET QR scanning page
/api/scan-qr POST Process QR scan

Admin Routes
Endpoint Method Description
/admin GET Admin panel
/admin/officers GET Manage officers
/api/admin/assign-officer POST Assign officer role
/api/admin/remove-officer POST Remove officer role
/api/users GET Get all users

Officer Routes
Endpoint Method Description
/officer/dashboard GET Officer dashboard
/api/events POST Create event
