from flask import Flask, request, jsonify
import qrcode
import os
from io import BytesIO
import base64

app = Flask(__name__)

# ===== HOME PAGE =====
@app.route('/')
def home():
    return """
    <!DOCTYPE html>
    <html>
    <head>
        <title>DIGITS QR Code Generator</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
                min-height: 100vh;
                display: flex;
                justify-content: center;
                align-items: center;
                background: linear-gradient(135deg, #800020 0%, #6B1D2F 40%, #4A0012 100%);
                padding: 20px;
                margin: 0;
            }
            .container {
                background: rgba(255, 255, 255, 0.08);
                backdrop-filter: blur(20px);
                padding: 40px 35px;
                border-radius: 30px;
                max-width: 480px;
                width: 100%;
                border: 1px solid rgba(255, 215, 0, 0.2);
                box-shadow: 0 25px 60px rgba(0, 0, 0, 0.6);
                position: relative;
                overflow: hidden;
            }
            /* Decorative accent line */
            .container::before {
                content: '';
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                height: 4px;
                background: linear-gradient(90deg, #FFD700, #F5C800, #FFD700);
            }
            .logo-container {
                text-align: center;
                margin-bottom: 15px;
                min-height: 120px;
                display: flex;
                justify-content: center;
                align-items: center;
            }
            .logo-container img {
                max-width: 200px;
                max-height: 150px;
                height: auto;
                display: inline-block;
                filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.3));
                transition: transform 0.3s ease;
            }
            .logo-container img:hover {
                transform: scale(1.05);
            }
            .logo-fallback {
                font-size: 64px;
                display: none;
            }
            h1 {
                color: #FFD700;
                text-align: center;
                font-size: 28px;
                font-weight: 700;
                margin-bottom: 4px;
                letter-spacing: 1px;
                text-shadow: 0 2px 10px rgba(255, 215, 0, 0.15);
            }
            .subtitle {
                color: rgba(255, 215, 0, 0.7);
                text-align: center;
                font-size: 14px;
                margin-bottom: 30px;
                font-weight: 300;
                letter-spacing: 0.5px;
            }
            .form-group {
                margin-bottom: 20px;
            }
            label {
                color: rgba(255, 215, 0, 0.9);
                display: block;
                margin-bottom: 8px;
                font-size: 14px;
                font-weight: 500;
                letter-spacing: 0.3px;
            }
            input {
                width: 100%;
                padding: 15px 18px;
                border: 2px solid rgba(255, 215, 0, 0.15);
                border-radius: 12px;
                background: rgba(255, 255, 255, 0.06);
                color: #fff;
                font-size: 16px;
                transition: all 0.3s ease;
            }
            input:focus {
                outline: none;
                border-color: #FFD700;
                background: rgba(255, 255, 255, 0.1);
                box-shadow: 0 0 25px rgba(255, 215, 0, 0.08);
            }
            input::placeholder {
                color: rgba(255, 255, 255, 0.3);
            }
            button {
                width: 100%;
                padding: 16px;
                border: none;
                border-radius: 12px;
                background: linear-gradient(135deg, #FFD700, #F5C800);
                color: #800020;
                font-size: 18px;
                font-weight: 700;
                cursor: pointer;
                transition: all 0.3s ease;
                letter-spacing: 0.5px;
                box-shadow: 0 4px 20px rgba(255, 215, 0, 0.2);
            }
            button:hover {
                transform: translateY(-2px);
                box-shadow: 0 8px 35px rgba(255, 215, 0, 0.35);
            }
            button:active {
                transform: scale(0.98);
            }
            button:disabled {
                opacity: 0.6;
                cursor: not-allowed;
                transform: none;
            }
            .qr-result {
                margin-top: 30px;
                text-align: center;
                display: none;
                animation: fadeIn 0.5s ease;
            }
            .qr-result.show {
                display: block;
            }
            .qr-box {
                background: white;
                padding: 20px;
                border-radius: 20px;
                display: inline-block;
                box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
                border: 3px solid #FFD700;
            }
            .qr-box img {
                max-width: 250px;
                width: 100%;
                height: auto;
                display: block;
            }
            .student-info {
                color: rgba(255, 255, 255, 0.8);
                margin-top: 15px;
                font-size: 14px;
                line-height: 1.8;
            }
            .student-info strong {
                color: #FFD700;
                font-size: 20px;
                font-weight: 700;
            }
            .student-info .section-label {
                color: #FFD700;
                font-weight: 500;
            }
            .actions {
                margin-top: 20px;
                display: flex;
                gap: 10px;
                flex-wrap: wrap;
                justify-content: center;
            }
            .btn-download {
                display: inline-block;
                padding: 12px 30px;
                background: linear-gradient(135deg, #FFD700, #F5C800);
                color: #800020;
                text-decoration: none;
                border-radius: 25px;
                font-weight: 700;
                font-size: 14px;
                transition: all 0.3s ease;
                box-shadow: 0 4px 15px rgba(255, 215, 0, 0.2);
            }
            .btn-download:hover {
                transform: translateY(-2px);
                box-shadow: 0 8px 25px rgba(255, 215, 0, 0.35);
            }
            .btn-new {
                padding: 12px 30px;
                background: rgba(255, 255, 255, 0.1);
                color: #FFD700;
                border: 2px solid rgba(255, 215, 0, 0.3);
                border-radius: 25px;
                font-weight: 600;
                font-size: 14px;
                cursor: pointer;
                transition: all 0.3s ease;
            }
            .btn-new:hover {
                background: rgba(255, 215, 0, 0.1);
                border-color: #FFD700;
            }
            .instruction {
                background: rgba(255, 215, 0, 0.06);
                border: 1px solid rgba(255, 215, 0, 0.12);
                border-radius: 12px;
                padding: 16px 20px;
                margin-top: 25px;
                font-size: 13px;
                color: rgba(255, 215, 0, 0.8);
                text-align: left;
            }
            .instruction li {
                margin: 6px 0;
                list-style: none;
            }
            .instruction li::before {
                content: "📌 ";
                color: #FFD700;
            }
            .footer {
                text-align: center;
                color: rgba(255, 215, 0, 0.4);
                font-size: 12px;
                margin-top: 25px;
                padding-top: 18px;
                border-top: 1px solid rgba(255, 215, 0, 0.08);
                letter-spacing: 0.5px;
            }
            .footer strong {
                color: rgba(255, 215, 0, 0.6);
            }
            .loading {
                display: inline-block;
                width: 20px;
                height: 20px;
                border: 3px solid rgba(128, 0, 32, 0.2);
                border-radius: 50%;
                border-top-color: #800020;
                animation: spin 1s ease-in-out infinite;
                vertical-align: middle;
                margin-right: 10px;
            }
            @keyframes spin {
                to { transform: rotate(360deg); }
            }
            @keyframes fadeIn {
                from {
                    opacity: 0;
                    transform: translateY(20px);
                }
                to {
                    opacity: 1;
                    transform: translateY(0);
                }
            }
            /* Responsive */
            @media (max-width: 480px) {
                .container {
                    padding: 25px 20px;
                }
                h1 {
                    font-size: 22px;
                }
                .qr-box img {
                    max-width: 200px;
                }
                .logo-container img {
                    max-width: 80px;
                    max-height: 60px;
                }
            }
        </style>
    </head>
    <body>
        <div class="container">
            <!-- LOGO SECTION - Tries multiple filename variations -->
            <div class="logo-container">
                <img id="logoImage" 
                     src="" 
                     alt="DIGITS Logo"
                     onerror="handleLogoError()">
                <div class="logo-fallback" id="logoFallback">🎓</div>
            </div>
            
            <h1>QRwerk Up</h1>
            <p class="subtitle">WARAY QR WARAY ATTENDANCE!</p>
            
            <form id="qrForm" onsubmit="generateQR(event)">
                <div class="form-group">
                    <label>👤 Full Name</label>
                    <input type="text" id="name" placeholder="e.g., Marasigan, Russel A." required autofocus>
                </div>
                <div class="form-group">
                    <label>📚 Section</label>
                    <input type="text" id="section" placeholder="e.g., AI-34" required>
                </div>
                <button type="submit" id="generateBtn">🔲 Generate QR Code</button>
            </form>
            
            <div class="qr-result" id="qrResult">
                <div class="qr-box">
                    <img id="qrImage" src="" alt="QR Code">
                </div>
                <div class="student-info">
                    <strong id="displayName">-</strong><br>
                    <span class="section-label">📍</span> <span id="displaySection">-</span>
                </div>
                <div class="actions">
                    <a id="downloadLink" class="btn-download" download="digits_qr.png">💾 Download QR</a>
                    <button class="btn-new" onclick="resetForm()">🔄 New QR</button>
                </div>
            </div>
            
            <div class="instruction">
                <li>Generate and save your QR code</li>
                <li>Show your QR code to the DIGITS officer at the event</li>
                <li>Bring your physical ID for verification</li>
            </div>
            
            <div class="footer">
                <strong>DIGITS Organization</strong> • QR Code Attendance System
            </div>
        </div>
        
        <script>
            // Try multiple logo formats (handles both .png and .PNG)
            function loadLogo() {
                const logo = document.getElementById('logoImage');
                const fallback = document.getElementById('logoFallback');
                
                // Try different filename variations
                const logoPaths = [
                    '/static/digits_logo.PNG',  // Your file (uppercase)
                    '/static/digits_logo.png',  // Lowercase version
                    '/static/digits-logo.PNG',
                    '/static/digits-logo.png',
                    '/static/logo.PNG',
                    '/static/logo.png',
                    '/static/DIGITS_logo.PNG',
                    '/static/DIGITS_logo.png'
                ];
                
                let currentIndex = 0;
                
                function tryNextLogo() {
                    if (currentIndex >= logoPaths.length) {
                        // None worked, show fallback
                        logo.style.display = 'none';
                        fallback.style.display = 'block';
                        return;
                    }
                    
                    logo.src = logoPaths[currentIndex];
                    currentIndex++;
                }
                
                // Handle error by trying next format
                window.handleLogoError = function() {
                    tryNextLogo();
                };
                
                // Start trying
                tryNextLogo();
            }
            
            // Load logo when page loads
            document.addEventListener('DOMContentLoaded', loadLogo);
            
            async function generateQR(e) {
                e.preventDefault();
                const name = document.getElementById('name').value.trim();
                const section = document.getElementById('section').value.trim();
                const btn = document.getElementById('generateBtn');
                
                if (!name || !section) {
                    alert('Please fill in all fields');
                    return;
                }
                
                btn.disabled = true;
                btn.innerHTML = '<span class="loading"></span> Generating...';
                
                try {
                    const response = await fetch('/generate_qr', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name, section })
                    });
                    const data = await response.json();
                    
                    if (data.error) {
                        alert(data.error);
                        btn.disabled = false;
                        btn.innerHTML = '🔲 Generate QR Code';
                        return;
                    }
                    
                    document.getElementById('qrImage').src = data.qr_image;
                    document.getElementById('displayName').textContent = name;
                    document.getElementById('displaySection').textContent = section;
                    
                    const downloadLink = document.getElementById('downloadLink');
                    downloadLink.href = data.qr_image;
                    downloadLink.download = `DIGITS_${name.replace(/\\s/g, '_')}_${section}.png`;
                    
                    const resultDiv = document.getElementById('qrResult');
                    resultDiv.className = 'qr-result show';
                    resultDiv.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    
                } catch (error) {
                    alert('Error generating QR code. Please try again.');
                } finally {
                    btn.disabled = false;
                    btn.innerHTML = '🔲 Generate QR Code';
                }
            }
            
            function resetForm() {
                document.getElementById('qrForm').reset();
                document.getElementById('qrResult').className = 'qr-result';
                document.getElementById('name').focus();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        </script>
    </body>
    </html>
    """

# ===== GENERATE QR CODE =====
@app.route('/generate_qr', methods=['POST'])
def generate_qr():
    try:
        data = request.get_json()
        name = data.get('name', '').strip()
        section = data.get('section', '').strip()
        
        if not name or not section:
            return jsonify({'error': 'Name and section are required'}), 400
        
        qr_data = f"Student: {name} | Section: {section}"
        
        qr = qrcode.QRCode(
            version=4,
            error_correction=qrcode.constants.ERROR_CORRECT_H,
            box_size=10,
            border=4
        )
        qr.add_data(qr_data)
        qr.make(fit=True)
        
        # QR Code colors: Maroon and Yellow
        img = qr.make_image(fill_color="#800020", back_color="#FFD700")
        
        buffer = BytesIO()
        img.save(buffer, format='PNG')
        buffer.seek(0)
        
        img_base64 = base64.b64encode(buffer.getvalue()).decode()
        
        return jsonify({
            'success': True,
            'qr_image': f'data:image/png;base64,{img_base64}',
            'name': name,
            'section': section
        })
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# ===== STATIC FILES =====
@app.route('/static/<path:filename>')
def serve_static(filename):
    """Serve static files (for logo)"""
    from flask import send_from_directory
    return send_from_directory('static', filename)

# ===== RUN =====
if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port)