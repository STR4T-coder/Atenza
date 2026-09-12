import os
import psycopg2
import psycopg2.extras
from werkzeug.security import generate_password_hash

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

DATABASE_URL = os.environ.get('DATABASE_URL')

def get_conn():
    if not DATABASE_URL:
        raise SystemExit("DATABASE_URL is not set.")
    url = DATABASE_URL
    if 'sslmode' not in url and url.startswith(('postgres://', 'postgresql://')):
        _host = url.split('@')[-1].split('?')[0].split(':')[0] if '@' in url else ''
        if _host not in ('localhost', '127.0.0.1', '::1'):
            sep = '&' if '?' in url else '?'
            url = f"{url}{sep}sslmode=require"
    return psycopg2.connect(url, cursor_factory=psycopg2.extras.DictCursor)

def check_admin():
    conn = get_conn()
    cursor = conn.cursor()

    # Check all users
    cursor.execute("SELECT student_id, last_name, first_name, is_admin FROM users ORDER BY id")
    users = cursor.fetchall()

    print("=" * 50)
    try:
        print("USERS IN DATABASE")
    except Exception:
        print("USERS IN DATABASE")
    print("=" * 50)

    if not users:
        try:
            print("No users found in database!")
        except Exception:
            print("No users found")
    else:
        for user in users:
            print(f"Student ID: {user['student_id']}")
            print(f"Last Name: {user['last_name']}")
            print(f"Is Admin: {user['is_admin']}")
            print("-" * 30)

    # Check specifically for admin
    cursor.execute("SELECT * FROM users WHERE student_id = 'ADMIN001'")
    admin = cursor.fetchone()

    print("=" * 50)
    if admin:
        try:
            print("Admin account EXISTS!")
        except Exception:
            print("Admin exists")
        print(f"   Student ID: {admin['student_id']}")
        print(f"   Last Name: {admin['last_name']}")
        print(f"   First Name: {admin['first_name']}")
        print(f"   Is Admin: {admin['is_admin']}")
    else:
        try:
            print("Admin account DOES NOT EXIST!")
            print("   Creating admin account...")
        except Exception:
            print("Creating admin")
        create_admin(cursor)
        conn.commit()
        try:
            print("Admin account created!")
        except Exception:
            print("Created")

    conn.close()

def create_admin(cursor):
    """Create admin account manually"""
    password_hash = generate_password_hash('admin123', method='pbkdf2:sha256:600000')
    cursor.execute('''
        INSERT INTO users (student_id, last_name, first_name, section, year_level, gender, password_hash, is_admin, is_verified, is_active)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    ''', ('ADMIN001', 'Admin', 'System', 'ADMIN', 'N/A', 'N/A', password_hash, 1, 1, 1))
    try:
        print("Admin created: ADMIN001 / admin123")
    except Exception:
        print("Admin created")

if __name__ == "__main__":
    check_admin()