// Removed unsafe top-level DOM access for admin inputs (caused runtime errors on pages without those elements)

// Global variables
let map, driverMarker, studentMap;
let busMarkers = [];
let socket;
let authToken = localStorage.getItem('authToken');
let currentUser = JSON.parse(localStorage.getItem('currentUser') || 'null');
let sessionTimeout;
let currentWatchId = null; // For tracking geolocation watch
const SESSION_DURATION = 30 * 60 * 1000; // 30 minutes in milliseconds

//button
function goHome() {
    // Mark the index to clear any active role (so student view won't stay active)
    try {
        sessionStorage.setItem('clearRole', '1');
    } catch (e) { /* ignore */ }
    // Log the user out when going Home to make sure they don't get immediately redirected back
    logout();
}

// Session Management Functions
function validateSession() {
    const authToken = localStorage.getItem('authToken');
    const currentUser = localStorage.getItem('currentUser');
    
    console.log('Validating session...');
    
    // If there's no auth token, clear any user data
    if (!authToken) {
        console.log('No auth token found - clearing user session');
        clearSession();
        return false;
    }
    
    // Check if currentUser exists
    if (!currentUser) {
        console.log('No user data found - clearing session');
        clearSession();
        return false;
    }
    
    console.log('Session valid');
    return true;
}

function clearSession() {
    console.log('Clearing user session...');
    authToken = null;
    currentUser = null;
    localStorage.removeItem('authToken');
    localStorage.removeItem('currentUser');
    localStorage.removeItem('sessionStartTime');
    
    if (socket) {
        socket.disconnect();
    }
    
    clearTimeout(sessionTimeout);
}

function setSessionTimeout() {
    // Clear any existing timeout
    clearTimeout(sessionTimeout);
    
    const lastActivityTime = Date.now();
    localStorage.setItem('lastActivityTime', lastActivityTime);
    
    // Set a timeout to auto-logout after inactivity
    sessionTimeout = setTimeout(() => {
        console.log('Session timeout - auto-logging out due to inactivity');
        clearSession();
        window.location.href = 'index.html';
    }, SESSION_DURATION);
    
    console.log('Session timeout set for', SESSION_DURATION / 60000, 'minutes');
}

function refreshSessionTimeout() {
    // This is called on user activity to reset the timeout
    const lastActivityTime = localStorage.getItem('lastActivityTime');
    const now = Date.now();
    
    if (lastActivityTime && (now - parseInt(lastActivityTime)) > SESSION_DURATION) {
        console.log('Session expired due to inactivity');
        clearSession();
        window.location.href = 'index.html';
        return;
    }
    
    setSessionTimeout();
}
// Initialize Socket.IO connection (idempotent)
function initSocket() {
    // Prevent creating multiple socket instances
    if (socket && socket.connected) {
        console.log('Socket already connected:', socket.id);
        return;
    }

    // Configure reconnect behavior to avoid tight loops during dev restarts
    socket = io({ reconnectionAttempts: Infinity, reconnectionDelay: 1000, reconnectionDelayMax: 10000 });
    
    socket.on('connect', () => {
        console.log('Connected to server, socket id:', socket.id);
    });

    socket.on('connect_error', (err) => {
        console.warn('Socket connect_error:', err && err.message ? err.message : err);
    });

    socket.on('reconnect_attempt', (attempt) => {
        console.log('Socket reconnect_attempt:', attempt);
    });

    socket.on('reconnect_failed', () => {
        console.warn('Socket reconnect_failed');
    });

    socket.on('reconnect', (attempt) => {
        console.log('Socket reconnected after attempts:', attempt);
    });
    
    socket.on('locationUpdate', (data) => {
        if (window.location.pathname.includes('student.html')) {
            updateBusLocationOnMap(data);
        }
    });
    
    socket.on('delayUpdate', (data) => {
        if (window.location.pathname.includes('student.html')) {
            addDelayAlert(data);
        }
    });
    
    socket.on('delayCleared', (data) => {
        if (window.location.pathname.includes('student.html')) {
            removeDelayAlert(data.driverId);
        }
    });
    
    socket.on('etaUpdate', (data) => {
        if (window.location.pathname.includes('student.html')) {
            activeETAs[data.driverId] = {
                destination: data.destination,
                eta: new Date(data.eta),
                driverEmail: data.driverEmail
            };
            displayETACountdowns();
        }
    });
    
    socket.on('etaCleared', (data) => {
        if (window.location.pathname.includes('student.html')) {
            delete activeETAs[data.driverId];
            displayETACountdowns();
        }
    });

    // Admins should reload drivers when server-side driver list changes
    socket.on('driversUpdated', (data) => {
        console.log('driversUpdated event received:', data);
        if (window.location.pathname.includes('admin.html')) {
            loadDrivers();
        }
    });
    
    socket.on('disconnect', (reason) => {
        console.log('Disconnected from server, reason:', reason);
    });
}

// API Helper functions
async function apiCall(endpoint, options = {}) {
    const defaultOptions = {
        headers: {
            'Content-Type': 'application/json',
            ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        }
    };
    
    const response = await fetch(`/api${endpoint}`, {
        ...defaultOptions,
        ...options,
        headers: { ...defaultOptions.headers, ...options.headers }
    });
    
    if (!response.ok) {
        // Try to parse JSON error body, fall back to text
        let errMsg = 'API request failed';
        try {
            const errJson = await response.json();
            errMsg = errJson.error || JSON.stringify(errJson);
        } catch (e) {
            try {
                errMsg = await response.text();
            } catch (e2) {
                // keep default
            }
        }
        throw new Error(`${response.status} ${response.statusText}: ${errMsg}`);
    }
    
    // Parse JSON but be resilient
    try {
        return await response.json();
    } catch (e) {
        return null;
    }
}

// Authentication functions
async function login(email, password, role) {
    try {
        const data = await apiCall('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password, role })
        });
        
        authToken = data.token;
        currentUser = data.user;
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('currentUser', JSON.stringify(currentUser));
        localStorage.setItem('sessionStartTime', Date.now());
        
        // Start session timeout after successful login
        setSessionTimeout();
        
        return data;
    } catch (error) {
        throw error;
    }
}

async function studentLogin(email) {
    try {
        const data = await apiCall('/auth/student-login', {
            method: 'POST',
            body: JSON.stringify({ email })
        });
        
        authToken = data.token;
        currentUser = data.user;
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('currentUser', JSON.stringify(currentUser));
        localStorage.setItem('sessionStartTime', Date.now());
        
        // Start session timeout after successful login
        setSessionTimeout();
        
        return data;
    } catch (error) {
        throw error;
    }
}

function logout() {
    console.log('User logging out');
    clearSession();
    window.location.href = 'index.html';
}

// Page initialization
document.addEventListener('DOMContentLoaded', () => {
    const currentPage = window.location.pathname.split('/').pop() || 'index.html';
    console.log('DOMContentLoaded fired, current page:', currentPage);
    
    // Validate session on every page load
    if (currentPage !== 'index.html' && currentPage !== 'index' && currentPage !== '') {
        console.log('Protected page - validating session');
        if (!validateSession()) {
            console.log('Session invalid - redirecting to index');
            window.location.href = 'index.html';
            return;
        }
        // Set session timeout for protected pages
        setSessionTimeout();
    }
    
    // Initialize Socket.IO
    initSocket();
    
    // Add activity listeners for session timeout refresh
    document.addEventListener('click', refreshSessionTimeout);
    document.addEventListener('keypress', refreshSessionTimeout);
    document.addEventListener('mousemove', () => {
        // Throttle mousemove to prevent excessive calls
        if (!window.lastMouseMove || Date.now() - window.lastMouseMove > 5000) {
            window.lastMouseMove = Date.now();
            refreshSessionTimeout();
        }
    });
    
    switch (currentPage) {
        case 'index.html':
        case 'index':
        case '':
            console.log('Initializing index page');
            initIndexPage();
            break;
        case 'admin.html':
            console.log('Initializing admin page');
            initAdminPage();
            break;
        case 'driver.html':
            console.log('Initializing driver page');
            initDriverPage();
            break;
        case 'student.html':
            console.log('Initializing student page');
            initStudentPage();
            break;
    }
});

// Index page functions
function updateCTAVisibility() {
    const cta = document.getElementById('login-cta');
    if (!cta) return;
    const anyActive = document.querySelector('.role-toggle button.active');
    if (anyActive) {
        cta.style.display = 'none';
    } else {
        cta.style.display = 'block';
    }
}

function initIndexPage() {
    console.log('initIndexPage() called');
    console.log('currentUser:', currentUser, 'authToken:', authToken);
    
    // Check if user is already logged in AND has a valid auth token
    // If token is missing, clear the user data as it's stale
    if (currentUser && authToken) {
        console.log('User already logged in, redirecting...');
        redirectToUserPage();
        return;
    } else if (currentUser && !authToken) {
        console.log('Stale user data found but no auth token - clearing...');
        currentUser = null;
        localStorage.removeItem('currentUser');
    }
    
    console.log('Setting up role toggle and login forms');
    // If navigated from Home, clear any previously-active role so student isn't preselected
    if (sessionStorage.getItem('clearRole')) {
        sessionStorage.removeItem('clearRole');
        document.body.className = '';
        document.querySelectorAll('.role-toggle button').forEach(btn => btn.classList.remove('active'));
        document.querySelectorAll('.login-view').forEach(view => {
            view.style.display = 'none';
            view.classList.add('hidden');
        });
        // Show a small index-level confirmation
        const indexAlert = document.getElementById('index-alert');
        if (indexAlert) showAlert(indexAlert, 'Returned home — cleared active role', 'success');
    }

    setupRoleToggle();
    setupLoginForms();
+
    // Ensure CTA visibility (show when no role selected)
+    updateCTAVisibility();
}

function redirectToUserPage() {
    switch (currentUser.role) {
        case 'admin':
            window.location.href = 'admin.html';
            break;
        case 'driver':
            window.location.href = 'driver.html';
            break;
        case 'student':
            window.location.href = 'student.html';
            break;
    }
}

function setupRoleToggle() {
    const roleToggle = document.querySelector('.role-toggle');
    
    console.log('Setting up role toggle');
    console.log('Role toggle element:', roleToggle);
    
    if (!roleToggle) {
        console.error('Role toggle element not found!');
        return;
    }
    
    roleToggle.addEventListener('click', (e) => {
        const button = e.target.closest('button');
        if (!button) return;
        
        e.preventDefault();
        e.stopPropagation();
        
        const role = button.getAttribute('data-role');
        console.log('Toggle button clicked, role:', role);
        
        // Update active button
        document.querySelectorAll('.role-toggle button').forEach(btn => {
            btn.classList.remove('active');
        });
        button.classList.add('active');
        console.log('Updated active button class');
        
        // Get role and show/hide views
        const roleValue = button.getAttribute('data-role');
        document.querySelectorAll('.login-view').forEach(view => {
            if (view.id === `${roleValue}-view`) {
                view.style.display = 'block';
                view.classList.remove('hidden');
                console.log('Showing view:', view.id);
            } else {
                view.style.display = 'none';
                view.classList.add('hidden');
            }
        });
        
        // Update body class for styling
        document.body.className = `${roleValue}-active`;
        console.log('Updated body class to:', document.body.className);
        
        // Hide CTA if present
        const cta = document.getElementById('login-cta');
        if (cta) cta.style.display = 'none';
        
        // Remove highlight if present
        roleToggle.classList.remove('highlight');
        
        // Setup login form listeners for the newly visible form
        setupLoginForms();
        updateCTAVisibility();
    });

    // Wire CTA button to draw attention to role toggle
    const ctaBtn = document.getElementById('login-cta-btn');
    if (ctaBtn) {
        ctaBtn.addEventListener('click', (e) => {
            e.preventDefault();
            const rt = document.querySelector('.role-toggle');
            if (!rt) return;
            rt.classList.add('highlight');
            rt.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(() => rt.classList.remove('highlight'), 1400);
        });
    }

    // Ensure CTA visibility on init
    updateCTAVisibility();
}

function setupLoginForms() {
    // Student login
    const studentLoginBtn = document.getElementById('student-login');
    if (studentLoginBtn) {
        studentLoginBtn.onclick = null;
        studentLoginBtn.addEventListener('click', (e) => {
            e.preventDefault();
            handleStudentLogin();
        });
    }

    // CTA visibility update in case forms change
    updateCTAVisibility();
    
    // Student OTP verification
    const studentVerifyOtpBtn = document.getElementById('student-verify-otp');
    if (studentVerifyOtpBtn) {
        studentVerifyOtpBtn.onclick = null;
        studentVerifyOtpBtn.addEventListener('click', (e) => {
            e.preventDefault();
            handleStudentVerifyOTP();
        });
    }
    
    // Student back button
    const studentBackBtn = document.getElementById('student-back');
    if (studentBackBtn) {
        studentBackBtn.onclick = null;
        studentBackBtn.addEventListener('click', (e) => {
            e.preventDefault();
            showStudentEmailForm();
        });
    }
    
    // Driver login
    const driverLoginBtn = document.getElementById('driver-login');
    if (driverLoginBtn) {
        driverLoginBtn.onclick = null;
        driverLoginBtn.addEventListener('click', (e) => {
            e.preventDefault();
            handleDriverLogin();
        });
    }

    // Driver autofill/test button (testing utility)
    const driverAutofillBtn = document.getElementById('driver-autofill-test');
    if (driverAutofillBtn) {
        driverAutofillBtn.onclick = null;
        driverAutofillBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            // Prompt for credentials (pre-fill with sensible defaults)
            const defaultEmail = (localStorage.getItem('lastTestDriverEmail') || 'apitest+test@students.cavendish.co.zm');
            const email = prompt('Test driver email:', defaultEmail);
            if (!email) return;
            const password = prompt('Test driver password:', 'driverpass123');
            if (!password) return;

            // Fill fields
            const emailEl = document.getElementById('driver-email');
            const pwEl = document.getElementById('driver-password');
            if (emailEl) emailEl.value = email;
            if (pwEl) pwEl.value = password;

            // Store the last test email for easier reuse
            localStorage.setItem('lastTestDriverEmail', email);

            // Offer to run login immediately
            if (confirm('Attempt login now with the provided test credentials?')) {
                await driverLoginWithCredentials(email, password);
            }
        });
    }
    
    // Admin login
    const adminLoginBtn = document.getElementById('admin-login');
    if (adminLoginBtn) {
        adminLoginBtn.onclick = null;
        adminLoginBtn.addEventListener('click', (e) => {
            e.preventDefault();
            handleAdminLogin();
        });
    }
}

async function handleStudentLogin() {
    const email = document.getElementById('student-email').value;
    const alertDiv = document.getElementById('student-alert');
    
    if (!email) {
        showAlert(alertDiv, 'Please enter your email address', 'error');
        return;
    }
    
    try {
        const response = await apiCall('/auth/student-login', {
            method: 'POST',
            body: JSON.stringify({ email })
        });
        
        // Store email temporarily for OTP verification
        sessionStorage.setItem('studentEmail', email);
        
        // Show OTP form and hide email form
        showAlert(alertDiv, 'OTP sent to your email', 'success');
        setTimeout(() => {
            showStudentOTPForm();
            // Start OTP timer
            startOTPTimer();
        }, 1000);
    } catch (error) {
        showAlert(alertDiv, error.message, 'error');
    }
}

async function handleDriverLogin() {
    const emailEl = document.getElementById('driver-email');
    const passwordEl = document.getElementById('driver-password');
    const alertDiv = document.getElementById('driver-alert');

    if (!emailEl || !passwordEl || !alertDiv) {
        console.error('Driver login form elements missing', { emailEl, passwordEl, alertDiv });
        return;
    }

    const email = emailEl.value.trim();
    const password = passwordEl.value.trim();
    
    if (!email || !password) {
        showAlert(alertDiv, 'Please fill in all fields', 'error');
        return;
    }
    
    try {
        await login(email, password, 'driver');
        window.location.href = 'driver.html';
    } catch (error) {
        console.warn('Login error:', error.message);
        
        // Fallback: check localStorage drivers for offline login
        const drivers = JSON.parse(localStorage.getItem('drivers') || '[]');
        const driverMatch = drivers.find(d => d.email === email && d.password === password);
        
        if (driverMatch) {
            console.log('Server unavailable, using offline driver credentials');
            // Create offline token and user
            authToken = 'offline_' + Date.now();
            currentUser = {
                id: driverMatch.id || email,
                email: driverMatch.email,
                role: 'driver',
                name: driverMatch.name,
                offline: true
            };
            localStorage.setItem('authToken', authToken);
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
            localStorage.setItem('sessionStartTime', Date.now());
            setSessionTimeout();
            
            showAlert(alertDiv, 'Offline mode: Connected to local data', 'success');
            setTimeout(() => {
                window.location.href = 'driver.html';
            }, 1000);
        } else {
            showAlert(alertDiv, 'Invalid credentials or server unavailable', 'error');
        }
    }
}

// Helper: attempt to log in a driver using explicit credentials (used by autofill/test button)
async function driverLoginWithCredentials(email, password) {
    const alertDiv = document.getElementById('driver-alert');
    try {
        await login(email, password, 'driver');
        showAlert(alertDiv, 'Login successful! Redirecting...', 'success');
        setTimeout(() => { window.location.href = 'driver.html'; }, 600);
    } catch (err) {
        console.warn('driverLoginWithCredentials failed:', err.message);
        showAlert(alertDiv, err.message || 'Login failed', 'error');
    }
}

async function handleAdminLogin() {
    const email = document.getElementById('admin-email').value;
    const password = document.getElementById('admin-password').value;
    const alertDiv = document.getElementById('admin-alert');
    
    if (!email || !password) {
        showAlert(alertDiv, 'Please fill in all fields', 'error');
        return;
    }
    
    try {
        await login(email, password, 'admin');
        window.location.href = 'admin.html';
    } catch (error) {
        showAlert(alertDiv, error.message, 'error');
    }
}

// OTP Helper Functions
function showStudentEmailForm() {
    const emailForm = document.getElementById('student-email-form');
    const otpForm = document.getElementById('student-otp-form');
    const alertDiv = document.getElementById('student-alert');
    
    if (emailForm) emailForm.style.display = 'block';
    if (otpForm) otpForm.style.display = 'none';
    if (alertDiv) alertDiv.innerHTML = '';
    
    // Clear OTP input
    const otpInput = document.getElementById('student-otp');
    if (otpInput) otpInput.value = '';
}

function showStudentOTPForm() {
    const emailForm = document.getElementById('student-email-form');
    const otpForm = document.getElementById('student-otp-form');
    
    if (emailForm) emailForm.style.display = 'none';
    if (otpForm) otpForm.style.display = 'block';
    
    // Focus on OTP input
    const otpInput = document.getElementById('student-otp');
    if (otpInput) {
        setTimeout(() => otpInput.focus(), 100);
    }
}

let otpTimerInterval;
function startOTPTimer() {
    let timeLeft = 300; // 5 minutes
    const timerElement = document.getElementById('otp-timer');
    
    // Clear any existing timer
    if (otpTimerInterval) clearInterval(otpTimerInterval);
    
    function updateTimer() {
        const minutes = Math.floor(timeLeft / 60);
        const seconds = timeLeft % 60;
        if (timerElement) {
            timerElement.textContent = `OTP expires in ${minutes}:${seconds.toString().padStart(2, '0')}`;
        }
        
        if (timeLeft <= 0) {
            clearInterval(otpTimerInterval);
            showStudentEmailForm();
            showAlert(document.getElementById('student-alert'), 'OTP expired. Please request a new OTP.', 'error');
        }
        timeLeft--;
    }
    
    updateTimer(); // Initial call
    otpTimerInterval = setInterval(updateTimer, 1000);
}

async function handleStudentVerifyOTP() {
    const email = sessionStorage.getItem('studentEmail');
    const otp = document.getElementById('student-otp').value;
    const alertDiv = document.getElementById('student-alert');
    
    if (!otp) {
        showAlert(alertDiv, 'Please enter the OTP', 'error');
        return;
    }
    
    if (otp.length !== 6) {
        showAlert(alertDiv, 'OTP must be 6 digits', 'error');
        return;
    }
    
    try {
        const response = await apiCall('/auth/verify-otp', {
            method: 'POST',
            body: JSON.stringify({ email, otp })
        });
        
        // Success - login the student
        authToken = response.token;
        currentUser = response.user;
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('currentUser', JSON.stringify(currentUser));
        localStorage.setItem('sessionStartTime', Date.now());
        
        // Clear session storage
        sessionStorage.removeItem('studentEmail');
        
        // Clear OTP timer
        if (otpTimerInterval) clearInterval(otpTimerInterval);
        
        // Start session timeout after successful login
        setSessionTimeout();
        
        showAlert(alertDiv, 'Login successful! Redirecting...', 'success');
        setTimeout(() => {
            window.location.href = 'student.html';
        }, 1000);
    } catch (error) {
        showAlert(alertDiv, error.message, 'error');
    }
}

// Admin page functions
function initAdminPage() {
    if (!currentUser || currentUser.role !== 'admin') {
        window.location.href = 'index.html';
        return;
    }
    
    loadDrivers();
    setupAdminEventListeners();
    // Join admins room for real-time updates
    if (socket) {
        socket.emit('joinRoom', 'admins');
    }
}

function setupAdminEventListeners() {
    const addDriverBtn = document.getElementById('add-driver-btn');
    const logoutBtn = document.getElementById('logout');
    
    if (addDriverBtn) {
        // Remove old listener by cloning
        const newAddBtn = addDriverBtn.cloneNode(true);
        addDriverBtn.parentNode.replaceChild(newAddBtn, addDriverBtn);
        
        newAddBtn.addEventListener('click', (e) => {
            e.preventDefault();
            handleAddDriver();
        });
    }

    // Sync queue button
    const syncBtn = document.getElementById('sync-queue-btn');
    if (syncBtn) {
        const newSyncBtn = syncBtn.cloneNode(true);
        syncBtn.parentNode.replaceChild(newSyncBtn, syncBtn);
        newSyncBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                newSyncBtn.disabled = true;
                showAlert(document.getElementById('add-driver-alert'), 'Syncing queued drivers...', 'success');
                await syncQueuedDrivers();
                showAlert(document.getElementById('add-driver-alert'), 'Sync completed', 'success');
            } catch (err) {
                showAlert(document.getElementById('add-driver-alert'), 'Sync failed: ' + (err.message || err), 'error');
            } finally {
                newSyncBtn.disabled = false;
            }
        });
    }
    
    if (logoutBtn) {
        // Remove old listener by cloning
        const newLogoutBtn = logoutBtn.cloneNode(true);
        logoutBtn.parentNode.replaceChild(newLogoutBtn, logoutBtn);
        
        newLogoutBtn.addEventListener('click', logout);
    }
}

async function loadDrivers() {
    try {
        // First try to load from database
        try {
            const drivers = await apiCall('/drivers');
                console.log('Loaded drivers from DB:', drivers);

                // Merge any locally queued drivers (not yet in DB) so a refresh
                // doesn't wipe out unsynced local entries. Queued drivers are
                // stored in `driverQueue` and may contain plaintext passwords.
                const queued = getQueuedDrivers();
                const merged = Array.isArray(drivers) ? drivers.slice() : [];
                queued.forEach(q => {
                    const exists = merged.some(d => (d.email || '').toLowerCase() === (q.email || '').toLowerCase());
                    if (!exists) merged.push(q);
                });

                console.log('Merged drivers (DB + queued):', merged);
                renderDriverList(merged);
                // Save merged list to local storage as backup
                localStorage.setItem('drivers', JSON.stringify(merged));

                // Sync queued drivers after loading from DB
                syncQueuedDrivers();
                return;
        } catch (dbError) {
            console.warn('Database error, loading from local storage:', dbError);
        }
        
        // Fallback to local storage
        const driversLocalStorage = JSON.parse(localStorage.getItem('drivers') || '[]');
        if (driversLocalStorage.length > 0) {
            renderDriverList(driversLocalStorage);
        } else {
            const driversList = document.getElementById('drivers');
            if (driversList) {
                driversList.innerHTML = '<li>No drivers added yet</li>';
            }
        }
    } catch (error) {
        console.error('Error loading drivers:', error);
    }
}

function renderDriverList(drivers) {
    const driversList = document.getElementById('drivers');
    if (!driversList) return;
    
    driversList.innerHTML = '';
    
    if (!drivers || drivers.length === 0) {
        driversList.innerHTML = '<li style="text-align: center; padding: 20px;">No drivers added yet</li>';
        return;
    }
    
    console.log('Rendering drivers:', drivers);
    drivers.forEach(driver => {
        const li = document.createElement('li');
        const driverId = driver._id || driver.id;
        // Detect whether this driver is synced to DB (ObjectId) or queued local.
        const isSynced = /^[0-9a-fA-F]{24}$/.test(driverId);
        const queuedBadge = isSynced ? '' : '<span class="queued-badge">Queued</span>';
        li.innerHTML = `
            <div class="driver-info">
                <strong>${driver.name || driver.email} ${queuedBadge}</strong>
                <span class="driver-email">${driver.email}</span>
            </div>
            <button class="remove-btn" onclick="removeDriver('${driverId}')">
                Remove
            </button>
            ${isSynced ? `<button class="impersonate-btn" onclick="impersonateDriver('${driverId}')">Login as driver</button>` : ''}
        `;
        driversList.appendChild(li);
    });
}

// Admin helper to impersonate and log in as a driver
async function impersonateDriver(driverId) {
    if (!confirm('Impersonate this driver and open driver view?')) return;
    try {
        const resp = await apiCall(`/drivers/${driverId}/impersonate`, { method: 'POST' });
        if (resp && resp.token) {
            authToken = resp.token;
            currentUser = resp.user;
            localStorage.setItem('authToken', authToken);
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
            localStorage.setItem('sessionStartTime', Date.now());
            showAlert(document.getElementById('add-driver-alert'), 'Logged in as driver. Redirecting...', 'success');
            setTimeout(() => { window.location.href = 'driver.html'; }, 800);
        }
    } catch (error) {
        console.error('Impersonate error:', error.message);
        showAlert(document.getElementById('add-driver-alert'), 'Failed to impersonate driver: ' + (error.message || ''), 'error');
    }
}

// Driver Queue Management for Offline Support
function getQueuedDrivers() {
    return JSON.parse(localStorage.getItem('driverQueue') || '[]');
}

function addToQueue(driver) {
    const queue = getQueuedDrivers();
    queue.push(driver);
    localStorage.setItem('driverQueue', JSON.stringify(queue));
    console.log('Driver queued for sync:', driver);
}

function removeFromQueue(email) {
    const queue = getQueuedDrivers();
    const filtered = queue.filter(d => d.email !== email);
    localStorage.setItem('driverQueue', JSON.stringify(filtered));
    console.log('Removed from queue:', email);
}

async function syncQueuedDrivers() {
    const queue = getQueuedDrivers();
    if (queue.length === 0) {
        console.log('No queued drivers to sync');
        return;
    }

    // Only attempt sync if current user is admin and we have an auth token
    if (!currentUser || currentUser.role !== 'admin' || !authToken) {
        console.log('Not an admin or not authenticated - skipping queued driver sync');
        return;
    }
    
    console.log('Syncing queued drivers:', queue);
    
    for (const driver of queue) {
        try {
            const response = await apiCall('/drivers', {
                method: 'POST',
                body: JSON.stringify({ 
                    email: driver.email, 
                    password: driver.password, 
                    name: driver.name 
                })
            });
            console.log('Queued driver synced to DB:', response);
            
            // Update localStorage drivers list with the DB response
            let driversList = JSON.parse(localStorage.getItem('drivers') || '[]');
            const index = driversList.findIndex(d => d.email === driver.email);
            if (index >= 0) {
                // Preserve plaintext password from queued driver locally until login
                if (!response.password && driver.password) response.password = driver.password;
                driversList[index] = response; // Replace with DB version (has _id)
            } else {
                if (!response.password && driver.password) response.password = driver.password;
                driversList.push(response);
            }
            localStorage.setItem('drivers', JSON.stringify(driversList));
            
            // Remove from queue
            removeFromQueue(driver.email);
            
            // Refresh UI and reload authoritative list from server
            renderDriverList(driversList);
            try {
                await loadDrivers();
            } catch (e) {
                console.warn('Failed to reload drivers after queued sync:', e.message);
            }
        } catch (error) {
            console.warn('Failed to sync driver:', driver.email, error);
            // If authorization error, surface it to UI and stop trying
            if (error.message && (error.message.includes('401') || error.message.toLowerCase().includes('admin access'))) {
                showAlert(document.getElementById('add-driver-alert'), 'Sync failed: Admin access required. Please log in as admin and retry.', 'error');
                break;
            }
            // Keep in queue for next sync attempt
        }
    }
}

// Set up periodic sync (every 10 seconds)
setInterval(syncQueuedDrivers, 10000);

async function handleAddDriver(e) {
    if (e) e.preventDefault();
    const addBtn = document.getElementById('add-driver-btn');
    if (addBtn) addBtn.disabled = true;

    const nameEl = document.getElementById('new-driver-name');
    const emailEl = document.getElementById('new-driver-email');
    const passwordEl = document.getElementById('new-driver-password');
    const alertDiv = document.getElementById('add-driver-alert');

    // Defensive checks to avoid "null is not an object" errors
    if (!nameEl || !emailEl || !passwordEl || !alertDiv) {
        console.error('Add driver form elements missing', { nameEl, emailEl, passwordEl, alertDiv });
        if (addBtn) addBtn.disabled = false;
        return;
    }

    const name = nameEl.value.trim();
    const email = emailEl.value.trim();
    const password = passwordEl.value.trim();

    console.log('Add driver clicked - Name:', name, 'Email:', email);

    if (!name || !email || !password) {
        showAlert(alertDiv, 'Please fill in all fields', 'error');
        if (addBtn) addBtn.disabled = false;
        return;
    }

    try {
        const newDriver = {
            id: Date.now().toString(),
            name: name,
            email: email,
            password: password,
            createdAt: new Date().toISOString()
        };
        
        // Check DB connectivity before pushing; if DB is down, do not add or queue
        try {
            const dbState = await apiCall('/debug/db');
            if (!dbState || !dbState.connected) {
                showAlert(alertDiv, 'Database unavailable. Driver not added. Please try again later.', 'error');
                if (addBtn) addBtn.disabled = false;
                return;
            }
        } catch (e) {
            console.warn('DB debug check failed:', e.message);
            showAlert(alertDiv, 'Database check failed. Driver not added.', 'error');
            if (addBtn) addBtn.disabled = false;
            return;
        }

        // Save to localStorage (readonly copy) and attempt to add directly to DB
        let driversList = JSON.parse(localStorage.getItem('drivers') || '[]');
        driversList.push(newDriver);
        localStorage.setItem('drivers', JSON.stringify(driversList));
        console.log('Driver saved to localStorage (temp):', newDriver);

        // Try to sync immediately
        let syncSuccess = false;
            // Only admins can add drivers via server; show helpful message if not admin
        if (!currentUser || currentUser.role !== 'admin') {
            showAlert(alertDiv, 'You must be logged in as an admin to add drivers (or the server will queue the driver).', 'error');
        }

        try {
            const response = await apiCall('/drivers', {
                method: 'POST',
                body: JSON.stringify({ email, password, name })
            });
            console.log('Driver added to database immediately:', response);
            
            // Normalize DB response and update localStorage with authoritative DB version
            response._id = response._id || response.id;
            const idx = driversList.findIndex(d => d.email === email);
            if (idx >= 0) {
                // Preserve plaintext password locally so the driver can login immediately/offline
                const existing = driversList[idx];
                if (!response.password && (existing.password || newDriver.password)) {
                    response.password = existing.password || newDriver.password;
                }
                driversList[idx] = response;
            } else {
                if (!response.password && newDriver.password) response.password = newDriver.password;
                driversList.push(response);
            }
            localStorage.setItem('drivers', JSON.stringify(driversList));
            
            // Remove from queue since it synced successfully
            removeFromQueue(email);
            syncSuccess = true;
            
            // Refresh drivers from server to ensure list is authoritative and includes server-side fields
            try {
                await loadDrivers();
            } catch (e) {
                console.warn('Failed to reload drivers after add:', e.message);
            }
        } catch (dbError) {
            console.warn('DB add driver failed:', dbError.message);
            const msg = dbError.message || '';
            if (msg.includes('401') || msg.toLowerCase().includes('admin access')) {
                showAlert(alertDiv, 'Admin access required. Please log in as admin to add drivers.', 'error');
            } else if (msg.includes('409')) {
                showAlert(alertDiv, 'Driver already exists. No new account created.', 'error');
            } else if (msg.includes('503') || msg.toLowerCase().includes('database')) {
                showAlert(alertDiv, 'Database unavailable. Driver not added. Please try again later.', 'error');
            } else {
                showAlert(alertDiv, `Add failed: ${msg}.`, 'error');
            }
        }
        
        // Clear form
        document.getElementById('new-driver-name').value = '';
        document.getElementById('new-driver-email').value = '';
        document.getElementById('new-driver-password').value = '';
        
        // Show appropriate message
        if (syncSuccess) {
            showAlert(alertDiv, `Driver added successfully! A welcome email was sent to ${email}.`, 'success');
        } else {
            // Older behavior: we used to queue locally — now we avoid queueing when DB is unavailable
            showAlert(alertDiv, 'Driver saved locally. Will sync when DB is available.', 'success');
        }
        
        // Refresh UI
        renderDriverList(driversList);
        
    } catch (error) {
        console.error('Add driver error:', error);
        showAlert(alertDiv, 'Error: ' + error.message, 'error');
    } finally {
        if (addBtn) addBtn.disabled = false;
    }
}

async function removeDriver(driverId) {
    if (!confirm('Are you sure you want to remove this driver?')) {
        return;
    }

    const alertDiv = document.getElementById('add-driver-alert');

    // If this is a locally-created driver (not a MongoDB ObjectId), remove locally without calling server
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(driverId);
    if (!isObjectId) {
        let driversLocalStorage = JSON.parse(localStorage.getItem('drivers') || '[]');
        driversLocalStorage = driversLocalStorage.filter(driver => driver._id !== driverId && driver.id !== driverId);
        localStorage.setItem('drivers', JSON.stringify(driversLocalStorage));
        renderDriverList(driversLocalStorage);
        showAlert(alertDiv, 'Driver removed locally', 'success');
        return;
    }

    try {
        await apiCall(`/drivers/${driverId}`, {
            method: 'DELETE'
        });

        // Remove from localStorage
        let driversLocalStorage = JSON.parse(localStorage.getItem('drivers') || '[]');
        driversLocalStorage = driversLocalStorage.filter(driver => {
            return driver._id !== driverId && driver.id !== driverId;
        });
        localStorage.setItem('drivers', JSON.stringify(driversLocalStorage));

        // Reload the driver list
        loadDrivers();

        showAlert(alertDiv, 'Driver removed successfully!', 'success');
    } catch (error) {
        // On error, also remove locally to avoid stale UI if server delete fails due to auth or network
        console.warn('Server delete failed, removing locally anyway:', error.message);
        let driversLocalStorage = JSON.parse(localStorage.getItem('drivers') || '[]');
        driversLocalStorage = driversLocalStorage.filter(driver => driver._id !== driverId && driver.id !== driverId);
        localStorage.setItem('drivers', JSON.stringify(driversLocalStorage));
        renderDriverList(driversLocalStorage);
        showAlert(alertDiv, 'Driver removed locally (server delete failed).', 'success');
    }
}

// Driver page functions
function initDriverPage() {
    if (!currentUser || currentUser.role !== 'driver') {
        window.location.href = 'index.html';
        return;
    }
    
    initDriverMap();
    setupDriverEventListeners();
    
    // Load active buses and refresh every 10 seconds
    loadBusesForDriver();
    setInterval(loadBusesForDriver, 10000);
}

function setupDriverEventListeners() {
    const startSharingBtn = document.getElementById('start-sharing');
    const stopSharingBtn = document.getElementById('stop-sharing');
    const logoutBtn = document.getElementById('logout');
    const homeBtn = document.getElementById('home-btn');
    const submitDelayBtn = document.getElementById('submit-delay');
    const clearDelayBtn = document.getElementById('clear-delay');
    const submitEtaBtn = document.getElementById('submit-eta');
    const clearEtaBtn = document.getElementById('clear-eta');
    
    if (startSharingBtn) {
        const newStartBtn = startSharingBtn.cloneNode(true);
        startSharingBtn.parentNode.replaceChild(newStartBtn, startSharingBtn);
        newStartBtn.addEventListener('click', startSharingLocation);
    }
    
    if (stopSharingBtn) {
        const newStopBtn = stopSharingBtn.cloneNode(true);
        stopSharingBtn.parentNode.replaceChild(newStopBtn, stopSharingBtn);
        newStopBtn.addEventListener('click', stopSharingLocation);
    }
    
    if (logoutBtn) {
        const newLogoutBtn = logoutBtn.cloneNode(true);
        logoutBtn.parentNode.replaceChild(newLogoutBtn, logoutBtn);
        newLogoutBtn.addEventListener('click', logout);
    }
    
    if (homeBtn) {
        const newHomeBtn = homeBtn.cloneNode(true);
        homeBtn.parentNode.replaceChild(newHomeBtn, homeBtn);
        newHomeBtn.addEventListener('click', goHome);
    }

    if (submitDelayBtn) {
        const newSubmitBtn = submitDelayBtn.cloneNode(true);
        submitDelayBtn.parentNode.replaceChild(newSubmitBtn, submitDelayBtn);
        newSubmitBtn.addEventListener('click', submitDelay);
    }

    if (clearDelayBtn) {
        const newClearBtn = clearDelayBtn.cloneNode(true);
        clearDelayBtn.parentNode.replaceChild(newClearBtn, clearDelayBtn);
        newClearBtn.addEventListener('click', clearDelay);
    }

    if (submitEtaBtn) {
        const newEtaBtn = submitEtaBtn.cloneNode(true);
        submitEtaBtn.parentNode.replaceChild(newEtaBtn, submitEtaBtn);
        newEtaBtn.addEventListener('click', submitETA);
    }

    if (clearEtaBtn) {
        const newClearEtaBtn = clearEtaBtn.cloneNode(true);
        clearEtaBtn.parentNode.replaceChild(newClearEtaBtn, clearEtaBtn);
        newClearEtaBtn.addEventListener('click', clearETA);
    }
}

function initDriverMap() {
    const mapElement = document.getElementById('map');
    if (!mapElement) {
        console.error('Map element not found');
        return;
    }
    
    const defaultLocation = { lat: -15.3875, lng: 28.3228 };
    
    try {
        // Initialize Leaflet map
        const defaultLatLng = [-15.3875, 28.3228];
        map = L.map(mapElement).setView(defaultLatLng, 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map);

        // Prepare a driver marker (not yet added until sharing starts)
        const blueIcon = L.icon({
            iconUrl: 'https://maps.google.com/mapfiles/ms/icons/blue-dot.png',
            iconSize: [25, 41],
            iconAnchor: [12, 41]
        });
        driverMarker = L.marker(defaultLatLng, { icon: blueIcon });
    } catch (error) {
        console.error('Error initializing map:', error);
        mapElement.innerHTML = '<p style="padding: 20px; text-align: center;">Error loading map</p>';
    }
}

function startSharingLocation() {
    if (!navigator.geolocation) {
        const alertDiv = document.getElementById('driver-alert');
        if (alertDiv) {
            showAlert(alertDiv, 'Geolocation is not supported by this browser.', 'error');
        }
        return;
    }
    
    const options = {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0
    };
    
    // Stop any existing watch
    if (currentWatchId !== null) {
        navigator.geolocation.clearWatch(currentWatchId);
    }

    // Send an immediate update to seed server/UI
    navigator.geolocation.getCurrentPosition((pos) => {
        try { handleLocationUpdate(pos); } catch (e) { console.warn('Immediate location send failed', e); }
    }, (err) => {
        console.warn('Immediate position failed', err);
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
    
    currentWatchId = navigator.geolocation.watchPosition(
        handleLocationUpdate,
        handleLocationError,
        options
    );
    
    // Update UI
    const statusDiv = document.getElementById('location-status');
    if (statusDiv) {
        statusDiv.textContent = 'Status: Sharing location...';
    }
    
    const startBtn = document.getElementById('start-sharing');
    const stopBtn = document.getElementById('stop-sharing');
    
    if (startBtn) startBtn.disabled = true;
    if (stopBtn) stopBtn.disabled = false;
}

async function handleLocationUpdate(position) {
    const { latitude, longitude, accuracy } = position.coords;
    console.log('Driver location update:', latitude, longitude, accuracy);
    
    try {
        // Send location to server
        const response = await apiCall('/locations', {
            method: 'POST',
            body: JSON.stringify({ latitude, longitude, accuracy })
        });
        console.log('Location post response:', response);
        
        // Update map (Leaflet)
        const newLatLng = [latitude, longitude];
        if (driverMarker) {
            driverMarker.setLatLng(newLatLng);
            if (!map.hasLayer(driverMarker)) {
                driverMarker.addTo(map);
            }
        } else {
            const blueIcon = L.icon({
                iconUrl: 'https://maps.google.com/mapfiles/ms/icons/blue-dot.png',
                iconSize: [25, 41],
                iconAnchor: [12, 41]
            });
            driverMarker = L.marker(newLatLng, { icon: blueIcon }).addTo(map);
        }

        if (map && map.setView) map.setView(newLatLng, map.getZoom() || 15);

        // Update status
        const statusEl = document.getElementById('location-status');
        if (statusEl) statusEl.textContent = `Status: Sharing (Accuracy: ${Math.round(accuracy)}m)`;
            
    } catch (error) {
        console.error('Error updating location:', error);
        const statusEl = document.getElementById('location-status');
        if (statusEl) statusEl.textContent = 'Status: Error sharing location';
    }
}

function handleLocationError(error) {
    console.error('Location error:', error);
    const statusEl = document.getElementById('location-status');
    if (statusEl) statusEl.textContent = 'Status: Location access denied';
}

function stopSharingLocation() {
    // Stop watching position
    if (currentWatchId !== null) {
        navigator.geolocation.clearWatch(currentWatchId);
        currentWatchId = null;
    }
    
    // Update UI
    const statusDiv = document.getElementById('location-status');
    if (statusDiv) {
        statusDiv.textContent = 'Status: Not sharing';
    }
    
    const startBtn = document.getElementById('start-sharing');
    const stopBtn = document.getElementById('stop-sharing');
    
    if (startBtn) startBtn.disabled = false;
    if (stopBtn) stopBtn.disabled = true;
    
    // Hide marker (Leaflet)
    try {
        if (driverMarker) {
            if (driverMarker.remove) driverMarker.remove();
            else if (map && map.hasLayer && map.hasLayer(driverMarker)) map.removeLayer(driverMarker);
        }
    } catch (err) { console.warn('Error removing driver marker', err); }
}

async function loadBusesForDriver() {
    try {
        if (!map) return;
        
        const locations = await apiCall('/locations/active');
        console.log('loadBusesForDriver - locations:', locations);
        
        // Clear old markers
        busMarkers.forEach(marker => {
            try { marker.remove(); } catch (e) { /* ignore */ }
        });
        busMarkers = [];
        
        // Update buses list
        const busesList = document.getElementById('buses-list');
        if (busesList) {
            if (!Array.isArray(locations) || locations.length === 0) {
                busesList.innerHTML = '<p style="text-align: center; color: #666; padding: 20px;">No active buses</p>';
            } else {
                busesList.innerHTML = locations.map(location => `
                    <div style="padding: 10px; border-bottom: 1px solid #eee; font-size: 14px;">
                        <strong>${location.driverEmail}</strong><br>
                        <small style="color: #666;">
                            Accuracy: ${Math.round(location.accuracy)}m<br>
                            Updated: ${new Date(location.timestamp).toLocaleTimeString()}
                        </small>
                    </div>
                `).join('');
            }
        }
        
        // Add markers for each active bus
        (Array.isArray(locations) ? locations : []).forEach(location => {
            const latlng = [location.latitude, location.longitude];
            const yellowIcon = L.icon({
                iconUrl: 'http://maps.google.com/mapfiles/ms/icons/yellow-dot.png',
                iconSize: [25, 41],
                iconAnchor: [12, 41]
            });
            const marker = L.marker(latlng, { icon: yellowIcon }).addTo(map);
            const popup = `
                <div style="font-size:12px;width:200px;">
                    <strong>Bus Location</strong><br>
                    Driver: ${location.driverEmail}<br>
                    Accuracy: ${Math.round(location.accuracy)}m<br>
                    Last Update: ${new Date(location.timestamp).toLocaleTimeString()}
                </div>
            `;
            marker.bindPopup(popup);
            busMarkers.push(marker);
        });
        
        console.log(`Loaded ${busMarkers.length} bus markers`);
    } catch (error) {
        console.error('Error loading buses:', error);
        const busesList = document.getElementById('buses-list');
        if (busesList) {
            busesList.innerHTML = '<p style="text-align: center; color: #d32f2f; padding: 20px;">Error loading buses</p>';
        }
    }
}

// Driver Delay Management
async function submitDelay() {
    const delayMinutes = document.getElementById('delay-minutes').value;
    const reason = document.getElementById('delay-reason').value;
    const message = document.getElementById('delay-message').value;
    const alertDiv = document.getElementById('driver-alert');
    const statusDiv = document.getElementById('delay-status');
    
    if (!delayMinutes || delayMinutes <= 0) {
        showAlert(alertDiv, 'Please enter delay minutes', 'error');
        return;
    }
    
    try {
        const response = await apiCall('/delays', {
            method: 'POST',
            body: JSON.stringify({ delayMinutes: parseInt(delayMinutes), reason, message })
        });
        
        // Update UI
        if (statusDiv) {
            statusDiv.textContent = `Delay Alert Active: ${delayMinutes} minutes (${reason})${message ? ' - ' + message : ''}`;
            statusDiv.style.background = 'rgba(255, 107, 107, 0.2)';
            statusDiv.style.color = '#ff9999';
        }
        
        document.getElementById('submit-delay').disabled = true;
        document.getElementById('clear-delay').disabled = false;
        
        // Clear form
        document.getElementById('delay-minutes').value = '';
        document.getElementById('delay-message').value = '';
        document.getElementById('delay-reason').value = 'Traffic';
        
        showAlert(alertDiv, 'Delay alert sent to all students!', 'success');
    } catch (error) {
        showAlert(alertDiv, error.message, 'error');
    }
}

async function clearDelay() {
    if (!confirm('Clear the delay alert?')) return;
    
    try {
        await apiCall('/delays/' + currentUser.userId || currentUser.id, {
            method: 'DELETE'
        });
        
        const statusDiv = document.getElementById('delay-status');
        if (statusDiv) {
            statusDiv.textContent = 'No active delays';
            statusDiv.style.background = '';
            statusDiv.style.color = '';
        }
        
        document.getElementById('submit-delay').disabled = false;
        document.getElementById('clear-delay').disabled = true;
        
        showAlert(document.getElementById('driver-alert'), 'Delay cleared!', 'success');
    } catch (error) {
        showAlert(document.getElementById('driver-alert'), error.message, 'error');
    }
}

// Driver ETA Management
async function submitETA() {
    const destination = document.getElementById('eta-destination').value;
    const etaMinutes = document.getElementById('eta-minutes').value;
    const alertDiv = document.getElementById('driver-alert');
    const statusDiv = document.getElementById('eta-status');
    
    if (!destination || !etaMinutes || etaMinutes <= 0) {
        showAlert(alertDiv, 'Please fill in destination and minutes', 'error');
        return;
    }
    
    try {
        await apiCall('/eta', {
            method: 'POST',
            body: JSON.stringify({ destination, etaMinutes: parseInt(etaMinutes) })
        });
        
        if (statusDiv) {
            statusDiv.textContent = `ETA Set: ${destination} in ${etaMinutes} minutes`;
            statusDiv.style.background = 'rgba(46, 204, 113, 0.2)';
            statusDiv.style.color = '#7fdbca';
        }
        
        document.getElementById('submit-eta').disabled = true;
        document.getElementById('clear-eta').disabled = false;
        
        // Clear form
        document.getElementById('eta-destination').value = '';
        document.getElementById('eta-minutes').value = '';
        
        showAlert(alertDiv, 'ETA sent to students!', 'success');
    } catch (error) {
        showAlert(alertDiv, error.message, 'error');
    }
}

async function clearETA() {
    if (!confirm('Clear the ETA?')) return;
    
    try {
        await apiCall('/eta', {
            method: 'DELETE'
        });
        
        const statusDiv = document.getElementById('eta-status');
        if (statusDiv) {
            statusDiv.textContent = 'No ETA set';
            statusDiv.style.background = '';
            statusDiv.style.color = '';
        }
        
        document.getElementById('submit-eta').disabled = false;
        document.getElementById('clear-eta').disabled = true;
        
        showAlert(document.getElementById('driver-alert'), 'ETA cleared!', 'success');
    } catch (error) {
        showAlert(document.getElementById('driver-alert'), error.message, 'error');
    }
}

// Student page functions
function initStudentPage() {
    setupStudentEventListeners();

    // Allow students to view active buses even when not logged in (guest view)
    const isStudent = currentUser && currentUser.role === 'student';

    if (!isStudent) {
        const alertDiv = document.getElementById('student-alert');
        if (alertDiv) showAlert(alertDiv, 'Viewing as guest — log in for personalized features', 'success');
        // hide logout if present
        const logoutBtn = document.getElementById('logout');
        if (logoutBtn) logoutBtn.style.display = 'none';
    }

    // Initialize map and data for all visitors
    initStudentMap();
    loadActiveBuses();
    loadDelayAlerts();
    loadETACountdowns();

    // Join student room for real-time updates (works for guests too)
    if (socket) {
        socket.emit('joinRoom', 'students');
    }

    // Refresh bus locations every 30 seconds
    setInterval(loadActiveBuses, 30000);

    // Refresh delays every 60 seconds
    setInterval(loadDelayAlerts, 60000);

    // Update ETA countdowns every second
    setInterval(updateETACountdowns, 1000);
}

function setupStudentEventListeners() {
    const homeBtn = document.getElementById('home-btn');
    
    if (homeBtn) {
        const newHomeBtn = homeBtn.cloneNode(true);
        homeBtn.parentNode.replaceChild(newHomeBtn, homeBtn);
        newHomeBtn.addEventListener('click', goHome);
    }
}

function initStudentMap() {
    const mapElement = document.getElementById('map');
    if (!mapElement) {
        console.error('Map element not found');
        return;
    }
    
    const defaultLocation = { lat: -15.3875, lng: 28.3228 };
    
    try {
        // Initialize Leaflet student map
        const defaultLatLng = [-15.3875, 28.3228];
        studentMap = L.map(mapElement).setView(defaultLatLng, 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors'
        }).addTo(studentMap);
    } catch (error) {
        console.error('Error initializing map:', error);
        mapElement.innerHTML = '<p style="padding: 20px; text-align: center;">Error loading map</p>';
    }
}

async function loadActiveBuses() {
    try {
        const locations = await apiCall('/locations/active');
        console.log('loadActiveBuses - fetched locations:', locations);
        updateBusDisplay(Array.isArray(locations) ? locations : []);
    } catch (error) {
        console.error('Error loading active buses:', error);
    }
}

function updateBusDisplay(locations) {
    updateBusList(locations);
    updateMapMarkers(locations);
}

function updateBusList(locations) {
    const busListElement = document.getElementById('bus-list');
    if (!busListElement) return;
    
    busListElement.innerHTML = '';
    
    if (locations.length === 0) {
        busListElement.innerHTML = '<p>No active buses at this time</p>';
        return;
    }
    
    // Group by driver and get most recent location
    const driverLocations = {};
    locations.forEach(loc => {
        if (!driverLocations[loc.driverEmail] || 
            new Date(loc.timestamp) > new Date(driverLocations[loc.driverEmail].timestamp)) {
            driverLocations[loc.driverEmail] = loc;
        }
    });
    
    Object.values(driverLocations).forEach(location => {
        const busItem = document.createElement('div');
        busItem.className = 'bus-item';
        busItem.innerHTML = `
            <h3>Bus Driver: ${location.driverEmail.split('@')[0]}</h3>
            <p>Last update: ${new Date(location.timestamp).toLocaleTimeString()}</p>
            <button onclick="centerMapOnBus(${location.latitude}, ${location.longitude})">
                View on Map
            </button>
        `;
        busListElement.appendChild(busItem);
    });
}

function updateMapMarkers(locations) {
    // Clear existing markers
    busMarkers.forEach(marker => {
        try { marker.remove(); } catch (e) { }
    });
    busMarkers = [];
    
    // Group by driver and get most recent location
    const driverLocations = {};
    locations.forEach(loc => {
        if (!driverLocations[loc.driverEmail] || 
            new Date(loc.timestamp) > new Date(driverLocations[loc.driverEmail].timestamp)) {
            driverLocations[loc.driverEmail] = loc;
        }
    });
    
    // Add markers for each active driver
    Object.values(driverLocations).forEach(location => {
        const latlng = [location.latitude, location.longitude];
        const busIcon = L.icon({
            iconUrl: 'http://maps.google.com/mapfiles/ms/icons/bus.png',
            iconSize: [25, 41],
            iconAnchor: [12, 41]
        });
        const marker = L.marker(latlng, { icon: busIcon }).addTo(studentMap);
        const popup = `
            <div>
                <h3>Bus Driver: ${location.driverEmail.split('@')[0]}</h3>
                <p>Last update: ${new Date(location.timestamp).toLocaleTimeString()}</p>
                <p>Accuracy: ${Math.round(location.accuracy || 0)}m</p>
            </div>
        `;
        marker.bindPopup(popup);
        busMarkers.push(marker);
    });
}

function updateBusLocationOnMap(locationData) {
    // Find existing marker for this driver or create new one
    let existingMarker = busMarkers.find(marker => {
        try {
            const latlng = marker.getLatLng();
            const popup = marker.getPopup && marker.getPopup();
            return popup && popup.getContent && popup.getContent().includes(locationData.driverEmail.split('@')[0]);
        } catch (e) {
            return false;
        }
    });

    const latlng = [locationData.latitude, locationData.longitude];
    if (existingMarker) {
        existingMarker.setLatLng(latlng);
    } else {
        const busIcon = L.icon({
            iconUrl: 'http://maps.google.com/mapfiles/ms/icons/bus.png',
            iconSize: [25, 41],
            iconAnchor: [12, 41]
        });
        const marker = L.marker(latlng, { icon: busIcon }).addTo(studentMap);
        marker.bindPopup(`<div><h3>Bus Driver: ${locationData.driverEmail.split('@')[0]}</h3></div>`);
        busMarkers.push(marker);
    }
    
    // Refresh the bus list
    loadActiveBuses();
}

function centerMapOnBus(lat, lng) {
    if (studentMap) {
        studentMap.setCenter({ lat, lng });
        studentMap.setZoom(16);
    }
}

// Student Delay Management
async function loadDelayAlerts() {
    try {
        const delays = await apiCall('/delays/active');
        displayDelayAlerts(delays);
    } catch (error) {
        console.error('Error loading delays:', error);
    }
}

// Store active ETAs in memory for countdown
let activeETAs = {};

async function loadETACountdowns() {
    try {
        const etas = await apiCall('/eta/active');
        activeETAs = {};
        
        etas.forEach(eta => {
            activeETAs[eta.driverId] = {
                destination: eta.destination,
                eta: new Date(eta.eta),
                driverEmail: eta.driverEmail
            };
        });
        
        displayETACountdowns();
    } catch (error) {
        console.error('Error loading ETAs:', error);
    }
}

function displayETACountdowns() {
    const etaList = document.getElementById('eta-list');
    if (!etaList) return;
    
    const etas = Object.values(activeETAs);
    
    if (etas.length === 0) {
        etaList.innerHTML = '<p style="text-align: center; color: #666; padding: 20px;">No ETAs available</p>';
        return;
    }
    
    etaList.innerHTML = '';
    
    etas.forEach((eta, index) => {
        const etaDiv = document.createElement('div');
        etaDiv.className = 'eta-item';
        etaDiv.id = `eta-${index}`;
        etaDiv.innerHTML = `
            <h3>🚌 Bus Driver: ${eta.driverEmail.split('@')[0]}</h3>
            <div class="destination">${eta.destination}</div>
            <div class="countdown-timer" id="countdown-${index}">Calculating...</div>
            <div class="countdown-progress">
                <div class="countdown-progress-bar" id="progress-${index}"></div>
            </div>
            <div class="eta-driver">${eta.driverEmail}</div>
        `;
        etaList.appendChild(etaDiv);
    });
    
    updateETACountdowns();
}

function updateETACountdowns() {
    const etas = Object.values(activeETAs);
    const now = new Date();
    
    etas.forEach((eta, index) => {
        const timeLeft = eta.eta - now;
        
        if (timeLeft <= 0) {
            const countdownEl = document.getElementById(`countdown-${index}`);
            const progressEl = document.getElementById(`progress-${index}`);
            if (countdownEl) countdownEl.textContent = '🎉 Bus Arriving Now!';
            if (progressEl) {
                progressEl.style.width = '100%';
                progressEl.classList.remove('warning', 'danger');
            }
            return;
        }
        
        const minutes = Math.floor(timeLeft / 60000);
        const seconds = Math.floor((timeLeft % 60000) / 1000);
        
        const countdownEl = document.getElementById(`countdown-${index}`);
        if (countdownEl) {
            countdownEl.textContent = `⏱️ Arrives in: ${minutes}m ${seconds}s`;
        }
        
        const progressEl = document.getElementById(`progress-${index}`);
        if (progressEl) {
            const totalSeconds = 5 * 60; // 5 minute default
            const elapsedSeconds = totalSeconds - (timeLeft / 1000);
            const progressPercent = Math.max(0, (elapsedSeconds / totalSeconds) * 100);
            
            progressEl.style.width = Math.min(progressPercent, 100) + '%';
            progressEl.classList.remove('warning', 'danger');
            
            if (minutes === 0 && seconds < 60) {
                progressEl.classList.add('danger');
            } else if (minutes <= 2) {
                progressEl.classList.add('warning');
            }
        }
    });
}

function addDelayAlert(delayData) {
    const delaysList = document.getElementById('delays-list');
    if (!delaysList) return;
    
    // Remove "No delays" message if present
    const noDelaysMsg = delaysList.querySelector('p');
    if (noDelaysMsg) noDelaysMsg.remove();
    
    // Check if alert already exists for this driver
    const existingAlert = delaysList.querySelector(`[data-driver-id="${delayData.driverId}"]`);
    if (existingAlert) {
        existingAlert.remove();
    }
    
    const delayItem = document.createElement('div');
    delayItem.className = 'delay-item';
    delayItem.setAttribute('data-driver-id', delayData.driverId);
    
    const driverName = delayData.driverEmail.split('@')[0];

    delayItem.innerHTML = `
        <h3>🚌 Bus Driver: ${driverName}</h3>
        <p><strong>⏱️ Delay: ${delayData.delayMinutes} minutes</strong></p>
        <span class="delay-reason">${delayData.reason}</span>
        ${delayData.message ? `<p style="margin-top: 8px; font-style: italic; color: #ddd;">Message: ${delayData.message}</p>` : ''}
    `;
    
    delaysList.insertBefore(delayItem, delaysList.firstChild);
}

function removeDelayAlert(driverId) {
    const delaysList = document.getElementById('delays-list');
    if (!delaysList) return;
    
    const alert = delaysList.querySelector(`[data-driver-id="${driverId}"]`);
    if (alert) {
        alert.remove();
    }
    
    // Show "No delays" message if list is empty
    if (delaysList.children.length === 0) {
        delaysList.innerHTML = '<p style="text-align: center; color: #666; padding: 20px;">No delays reported</p>';
    }
}

function displayDelayAlerts(delays) {
    const delaysList = document.getElementById('delays-list');
    if (!delaysList) return;
    
    delaysList.innerHTML = '';
    
    if (!delays || delays.length === 0) {
        delaysList.innerHTML = '<p style="text-align: center; color: #666; padding: 20px;">No delays reported</p>';
        return;
    }
    
    delays.forEach(delay => {
        const delayItem = document.createElement('div');
        delayItem.className = 'delay-item';
        delayItem.setAttribute('data-driver-id', delay.driverId);
        
        const driverName = delay.driverEmail.split('@')[0];
        delayItem.innerHTML = `
            <h3>🚌 Bus Driver: ${driverName}</h3>
            <p><strong>⏱️ Delay: ${delay.delayMinutes} minutes</strong></p>
            <span class="delay-reason">${delay.reason}</span>
            ${delay.message ? `<p style="margin-top: 8px; font-style: italic; color: #ddd;">Message: ${delay.message}</p>` : ''}
        `;
        delaysList.appendChild(delayItem);
    });
}

// Utility functions
function navigateTo(page) {
    window.location.href = page;
}

function showAlert(element, message, type = 'info') {
    if (!element) return;
    
    element.textContent = message;
    element.className = `alert ${type}`;
    element.style.display = 'block';
    
    setTimeout(() => {
        element.style.display = 'none';
    }, 5000);
}

// Leaflet is loaded via script tag; this stub remains for compatibility
function initMap() {
    console.log('Map library loaded');
}
