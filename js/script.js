// App State
const state = {
    admin: {
        email: "jacobmusungwa@gmail.com",
        password: "lexie"
    },
    drivers: JSON.parse(localStorage.getItem('drivers') || '[]'),
    locations: JSON.parse(localStorage.getItem('locations') || '[]'),
    currentUser: null,
    watchId: null
};

// DOM Ready
document.addEventListener('DOMContentLoaded', function() {
    // Initialize based on current page
    const path = window.location.pathname.split('/').pop();
    
    if (path === 'index.html') {
        initIndexPage();
    } else if (path === 'admin.html') {
        initAdminPage();
    } else if (path === 'driver.html') {
        initDriverPage();
    } else if (path === 'student.html') {
        initStudentPage();
    }
});

// Page Initializers
function initIndexPage() {
    // Set student as default active role
    document.body.classList.add('student-active');
    
    // Role toggle functionality
    document.querySelectorAll('.role-toggle button').forEach(btn => {
        btn.addEventListener('click', function() {
            // Update active button
            document.querySelectorAll('.role-toggle button').forEach(b => {
                b.classList.remove('active');
            });
            this.classList.add('active');
            
            // Update body class for background
            document.body.className = '';
            document.body.classList.add(`${this.dataset.role}-active`);
            
            // Hide all views with animation
            document.querySelectorAll('.login-view').forEach(view => {
                view.classList.add('hidden');
            });
            
            // Show selected view after a short delay for animation
            setTimeout(() => {
                document.querySelectorAll('.login-view').forEach(view => {
                    view.style.display = 'none';
                    view.classList.remove('hidden');
                });
                const targetView = document.getElementById(`${this.dataset.role}-view`);
                targetView.style.display = 'block';
            }, 300);
        });
    });
    
    // Login handlers with unique IDs
    document.getElementById('student-login')?.addEventListener('click', handleStudentLogin);
    document.getElementById('driver-login')?.addEventListener('click', handleDriverLogin);
    document.getElementById('admin-login')?.addEventListener('click', handleAdminLogin);
}

// Authentication functions
function showAlert(message) {
    const alertDiv = document.getElementById('student-alert');
    alertDiv.textContent = message;
    alertDiv.style.display = 'block'; // Make it visible
}

function handleStudentLogin() {
    const email = document.getElementById('student-email').value;
    if (email.toLowerCase().endsWith('@students.cavendish.co.zm')) {
        window.location.href = 'student.html';
    } else {
        showAlert('Please use your school email');
    }
}

// function handleDriverLogin() {
//     const email = document.getElementById('driver-email').value;
//     const password = document.getElementById('driver-password').value;
    
//     const validDriver = state.drivers.some(driver => 
//         driver.email === email && driver.password === password
//     );
    
//     if (validDriver) {
//         state.currentUser = { email, role: 'driver' };
//         window.location.href = 'driver.html';
//     } else {
//         alert('Invalid driver credentials');
//     }
// }
//NEW DRIVER LOG IN FUNCTION
function handleDriverLogin() {
    const email = document.getElementById('driver-email').value.trim();
    const password = document.getElementById('driver-password').value.trim();
    
    const validDriver = state.drivers.some(driver => 
        driver.email.toLowerCase() === email.toLowerCase() && driver.password === password
    );
    
    if (validDriver) {
        state.currentUser = { email, role: 'driver' };
        localStorage.setItem('currentUser', JSON.stringify(state.currentUser));
        window.location.href = 'driver.html';
    } else {
        showAlert('Invalid driver credentials');
    }
}

function showAlert(message) {
    const alertDiv = document.getElementById('driver-alert');
    alertDiv.textContent = message;
    alertDiv.style.display = 'block';
    alertDiv.style.color = 'red';
    alertDiv.style.marginTop = '10px'; // Position below the button
}
function initDriverPage() {
    const storedUser = localStorage.getItem('currentUser');
    
    if (!storedUser || JSON.parse(storedUser).role !== 'driver') {
        window.location.href = 'index.html';
    }
}


// function handleAdminLogin() {
//     const email = document.getElementById('admin-email').value;
//     const password = document.getElementById('admin-password').value;
    
//     if (email === state.admin.email && password === state.admin.password) {
//         state.currentUser = { email, role: 'admin' };
//         window.location.href = '../public/admin.html';
//     } else {
//         showalert('Invalid admin credentials');
//     }
// }
function handleAdminLogin() {
    const email = document.getElementById('admin-email').value.trim();
    const password = document.getElementById('admin-password').value.trim();

    if (email === state.admin.email && password === state.admin.password) {
        state.currentUser = { email, role: 'admin' };
        localStorage.setItem('currentUser', JSON.stringify(state.currentUser));

        window.location.href = '../public/admin.html';
    } else {
        showAlert('Invalid admin credentials');
    }
}

function showAlert(message) {
    const alertDiv = document.getElementById('admin-alert');
    alertDiv.textContent = message;
    alertDiv.style.display = 'block';
    alertDiv.style.color = 'red';
    alertDiv.style.marginTop = '10px'; // Position under the button
}


// Admin Page Functions
function initAdminPage() {
    const storedUser = localStorage.getItem('currentUser');
    
    if (!storedUser || JSON.parse(storedUser).role !== 'admin') {
        window.location.href = 'index.html';
    }
    
    // Load driver list
    renderDriverList();
    
    // Setup event listeners
    document.getElementById('add-driver-btn').addEventListener('click', addNewDriver);
    document.getElementById('logout').addEventListener('click', logout);
}

// function renderDriverList() {
//     const listElement = document.getElementById('drivers');
//     listElement.innerHTML = '';
    
//     state.drivers.forEach((driver, index) => {
//         const li = document.createElement('li');
//         li.innerHTML = `
//             ${driver.email}
//             <button class="delete-driver" data-index="${index}">Delete</button>
//         `;
//         listElement.appendChild(li);
//     });
    
//     // Add delete handlers
//     document.querySelectorAll('.delete-driver').forEach(btn => {
//         btn.addEventListener('click', function() {
//             deleteDriver(parseInt(this.dataset.index));
//         });
//     });
// }
const states = {
    drivers: [
        { email: "" },
    ]
};

// Function to render the driver list
function renderDriverList() {
    const listElement = document.getElementById('drivers');
    listElement.innerHTML = ''; // Clear list before re-rendering

    states.drivers.forEach((driver, index) => {
        const li = document.createElement('li');
        li.innerHTML = `
            ${driver.email}
            <button class="delete-driver" data-index="${index}">Delete</button>
        `;
        listElement.appendChild(li);
    });
}

// Function to add a new driver
function addDriver(email) {
    if (email.trim() !== "") {
        states.drivers.push({ email }); // Add driver to states
        renderDriverList(); // Refresh list after adding
    } else {
        console.warn("Invalid email input.");
    }
}

// Function to delete a driver
function deleteDriver(index) {
    if (index >= 0 && index < states.drivers.length) {
        states.drivers.splice(index, 1); // Remove driver from states
        renderDriverList(); // Refresh list after deletion
    }
}

// Event listener for delete buttons using event delegation
document.getElementById('drivers').addEventListener('click', function(event) {
    if (event.target.classList.contains('delete-driver')) {
        const index = parseInt(event.target.dataset.index);
        deleteDriver(index);
    }
});

// Event listener for adding drivers
document.getElementById('add-driver-btn').addEventListener('click', function() {
    const emailInput = document.getElementById('new-driver-email');
    const email = emailInput.value.trim();

    if (email) {
        addDriver(email);
        emailInput.value = ""; // Clear input after adding
    } else {
        alert("Please enter a valid email.");
    }
});

// Initial render when DOM loads
document.addEventListener("DOMContentLoaded", renderDriverList);


//delegated event button
// function renderDriverList() {
//     const listElement = document.getElementById('drivers');
//     listElement.innerHTML = '';

//     state.drivers.forEach((driver, index) => {
//         const li = document.createElement('li');
//         li.innerHTML = `
//             ${driver.email}
//             <button class="delete-driver" data-index="${index}">Delete</button>
//         `;
//         listElement.appendChild(li);
//     });

//     // Event delegation for delete buttons
//     listElement.addEventListener('click', function(event) {
//         if (event.target.classList.contains('delete-driver')) {
//             const index = parseInt(event.target.dataset.index);
//             deleteDriver(index);
//         }
//     });
// }


function addNewDriver() {
    const email = document.getElementById('new-driver-email').value;
    const password = document.getElementById('new-driver-password').value;
    
    if (email && password) {
        state.drivers.push({ email, password });
        localStorage.setItem('drivers', JSON.stringify(state.drivers));
        renderDriverList();
    }
}

// Global map variables
let map;
let driverMarker;
let studentMap;
let busMarkers = [];

// Driver Page Functions
function initDriverPage() {
    if (!state.currentUser || state.currentUser.role !== 'driver') {
        window.location.href = 'index.html';
        return;
    }
    
    // Setup event listeners
    document.getElementById('start-sharing').addEventListener('click', startSharingLocation);
    document.getElementById('stop-sharing').addEventListener('click', stopSharingLocation);
    document.getElementById('logout').addEventListener('click', logout);
    
    // Initialize map when Google Maps API is loaded
    initDriverMap();
}

function initDriverMap() {
    // Create a map centered on a default location (e.g., Cavendish University)
    const defaultLocation = { lat: -15.3875, lng: 28.3228 }; // Lusaka coordinates - adjust as needed
    
    map = new google.maps.Map(document.getElementById('map'), {
        zoom: 15,
        center: defaultLocation,
        mapTypeId: google.maps.MapTypeId.ROADMAP,
        mapTypeControl: false,
        streetViewControl: false
    });
    
    // Create a marker for the driver's position (initially hidden)
    driverMarker = new google.maps.Marker({
        position: defaultLocation,
        map: null, // Don't show until we have a location
        title: 'Your Location',
        icon: {
            url: 'http://maps.google.com/mapfiles/ms/icons/blue-dot.png'
        }
    });
}

function startSharingLocation() {
    // Check if browser supports geolocation
    if (!navigator.geolocation) {
        alert('Geolocation is not supported by your browser');
        return;
    }
    
    // Update UI
    document.getElementById('location-status').textContent = 'Status: Initializing...';
    document.getElementById('start-sharing').disabled = true;
    
    // Start watching position with Google Maps integration
    state.watchId = navigator.geolocation.watchPosition(
        position => {
            const location = {
                lat: position.coords.latitude,
                lng: position.coords.longitude,
                timestamp: Date.now(),
                driver: state.currentUser.email,
                accuracy: position.coords.accuracy
            };
            
            // Save to state and localStorage
            state.locations.push(location);
            localStorage.setItem('locations', JSON.stringify(state.locations));
            
            // Update UI
            document.getElementById('location-status').textContent = 
                `Status: Sharing (${location.lat.toFixed(4)}, ${location.lng.toFixed(4)})`;
            
            // Update map with current position
            updateDriverMapPosition(location);
            
            // Enable stop button
            document.getElementById('stop-sharing').disabled = false;
        },
        error => {
            console.error('Geolocation error:', error);
            document.getElementById('location-status').textContent = `Error: ${error.message}`;
            document.getElementById('start-sharing').disabled = false;
        },
        { 
            enableHighAccuracy: true,
            maximumAge: 10000,      // Accept positions up to 10 seconds old
            timeout: 5000           // Wait up to 5 seconds for a position
        }
    );
}

function updateDriverMapPosition(location) {
    // Create LatLng object
    const position = new google.maps.LatLng(location.lat, location.lng);
    
    // Update marker position
    driverMarker.setPosition(position);
    
    // Show marker if it's not already on the map
    if (driverMarker.getMap() === null) {
        driverMarker.setMap(map);
    }
    
    // Center map on driver's position
    map.setCenter(position);
    
    // Optional: Add accuracy circle
    if (location.accuracy) {
        // Remove old circle if exists
        if (window.accuracyCircle) {
            window.accuracyCircle.setMap(null);
        }
        
        // Create new accuracy circle
        window.accuracyCircle = new google.maps.Circle({
            map: map,
            center: position,
            radius: location.accuracy,
            strokeColor: '#4285F4',
            strokeOpacity: 0.8,
            strokeWeight: 2,
            fillColor: '#4285F4',
            fillOpacity: 0.1
        });
    }
}

function stopSharingLocation() {
    if (state.watchId) {
        navigator.geolocation.clearWatch(state.watchId);
        state.watchId = null;
        
        // Update UI
        document.getElementById('location-status').textContent = 'Status: Not sharing';
        document.getElementById('stop-sharing').disabled = true;
        document.getElementById('start-sharing').disabled = false;
        
        // Hide marker
        if (driverMarker) {
            driverMarker.setMap(null);
        }
        
        // Hide accuracy circle
        if (window.accuracyCircle) {
            window.accuracyCircle.setMap(null);
        }
    }
}

// Student Page Functions
function initStudentPage() {
    // Initialize Google Maps
    initStudentMap();
    
    // Start tracking buses
    startTracking();
    
    // Setup logout button
    document.getElementById('logout').addEventListener('click', logout);
}

function initStudentMap() {
    // Create a map centered on a default location (e.g., Cavendish University)
    const defaultLocation = { lat: -15.3875, lng: 28.3228 }; // Lusaka coordinates - adjust as needed
    
    studentMap = new google.maps.Map(document.getElementById('map'), {
        zoom: 13,
        center: defaultLocation,
        mapTypeId: google.maps.MapTypeId.ROADMAP
    });
}

function startTracking() {
    // Initial update
    updateBusLocations();
    
    // Refresh bus locations every 5 seconds
    setInterval(() => {
        updateBusLocations();
    }, 5000);
}

function updateBusLocations() {
    const now = Date.now();
    const activeLocations = state.locations.filter(
        loc => now - loc.timestamp < 30000 // 30 seconds old or newer
    );
    
    updateBusList(activeLocations);
    updateMapMarkers(activeLocations);
}

function updateBusList(locations) {
    const listElement = document.getElementById('bus-list');
    listElement.innerHTML = '';
    
    // Group locations by driver
    const driverLocations = {};
    locations.forEach(loc => {
        if (!driverLocations[loc.driver]) {
            driverLocations[loc.driver] = [];
        }
        driverLocations[loc.driver].push(loc);
    });
    
    // Get the most recent location for each driver
    const drivers = Object.keys(driverLocations);
    drivers.forEach(driver => {
        const driverLocs = driverLocations[driver];
        const mostRecent = driverLocs.reduce((prev, current) => 
            (prev.timestamp > current.timestamp) ? prev : current
        );
        
        const li = document.createElement('li');
        li.innerHTML = `
            <strong>${driver}</strong><br>
            Last update: ${new Date(mostRecent.timestamp).toLocaleTimeString()}
        `;
        listElement.appendChild(li);
        
        // Add click event to center map on this bus
        li.addEventListener('click', () => {
            const position = new google.maps.LatLng(mostRecent.lat, mostRecent.lng);
            studentMap.setCenter(position);
            studentMap.setZoom(16);
        });
    });
    
    // Show message if no buses are active
    if (drivers.length === 0) {
        listElement.innerHTML = '<p>No active buses at this time</p>';
    }
}

function updateMapMarkers(locations) {
    // Clear existing markers
    busMarkers.forEach(marker => marker.setMap(null));
    busMarkers = [];
    
    // Group locations by driver
    const driverLocations = {};
    locations.forEach(loc => {
        if (!driverLocations[loc.driver]) {
            driverLocations[loc.driver] = [];
        }
        driverLocations[loc.driver].push(loc);
    });
    
    // Add a marker for each driver's most recent location
    Object.keys(driverLocations).forEach(driver => {
        const driverLocs = driverLocations[driver];
        const mostRecent = driverLocs.reduce((prev, current) => 
            (prev.timestamp > current.timestamp) ? prev : current
        );
        
        const marker = new google.maps.Marker({
            position: { lat: mostRecent.lat, lng: mostRecent.lng },
            map: studentMap,
            title: driver,
            icon: {
                url: 'http://maps.google.com/mapfiles/ms/icons/bus.png'
            }
        });
        
        // Add info window with driver info
        const infoWindow = new google.maps.InfoWindow({
            content: `
                <div>
                    <h3>Bus Driver: ${driver}</h3>
                    <p>Last update: ${new Date(mostRecent.timestamp).toLocaleTimeString()}</p>
                </div>
            `
        });
        
        marker.addListener('click', () => {
            infoWindow.open(studentMap, marker);
        });
        
        busMarkers.push(marker);
    });
}

// Fix the logout function
// function logout() {
//     state.currentUser = null;
//     if (state.watchId) {
//         navigator.geolocation.clearWatch(state.watchId);
//         state.watchId = null;
//     }
//     window.location.href = 'index.html';
// }
function logout() {
    localStorage.removeItem("currentUser"); // Or sessionStorage
    sessionStorage.removeItem("currentUser");
    if (state.watchId) {
        navigator.geolocation.clearWatch(state.watchId);
        state.watchId = null;
    }
    window.location.href = 'index.html';
}
