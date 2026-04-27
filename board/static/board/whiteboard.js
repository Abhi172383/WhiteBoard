/**
 * Collaborative Whiteboard - Modern UI
 * Features: Real-time sync, cursors, users, save/load, share, drag&resize
 */

// ==================== Canvas Setup ====================
const canvas = document.getElementById('whiteboard');
const ctx = canvas.getContext('2d', { alpha: false });

// ==================== State ====================
const state = {
    shapes: new Map(),
    shapeOrder: [],
    clientId: null,
    username: null,
    userColor: null,
    currentTool: 'select',
    currentColor: '#000000',
    strokeWidth: 2,
    isDrawing: false,
    startX: 0,
    startY: 0,
    currentShapeId: null,
    ws: null,
    pendingRedraw: false,
    remoteCursors: new Map(),
    users: new Map(),
    // Drag/Resize state
    selectedShapeId: null,
    isDragging: false,
    isResizing: false,
    dragOffsetX: 0,
    dragOffsetY: 0,
    // Freehand drawing
    freehandPoints: [],
    // Sticky notes
    stickyNotes: new Map(),
    role: null,
};

// Room name from URL
const pathParts = window.location.pathname.split('/').filter(Boolean);
// Remove empty strings and handle trailing slashes
const roomName = pathParts.length > 0 ? pathParts[pathParts.length - 1].replace(/\/$/, '') : 'default';
const roomUrl = window.location.origin + '/' + roomName + '/';

console.log('[Whiteboard] Room:', roomName, 'Path parts:', pathParts);
console.log('[WebSocket] Will connect to:', `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/board/${roomName}/`);

// ==================== Utility Functions ====================

function generateShapeId() {
    return `shape_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

function requestRedraw() {
    if (!state.pendingRedraw) {
        state.pendingRedraw = true;
        requestAnimationFrame(() => {
            redraw();
            state.pendingRedraw = false;
        });
    }
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ==================== Canvas Management ====================

function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const container = canvas.parentElement;

    if (!container) {
        console.error('[resizeCanvas] Canvas parent not found');
        return;
    }

    const displayWidth = container.clientWidth;
    const displayHeight = container.clientHeight;

    console.log('[resizeCanvas] Container size:', displayWidth, 'x', displayHeight);

    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    canvas.style.width = `${displayWidth}px`;
    canvas.style.height = `${displayHeight}px`;

    // Reset transform before scaling
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);

    drawGrid();
    redraw();
}

function drawGrid() {
    const width = canvas.width / (window.devicePixelRatio || 1);
    const height = canvas.height / (window.devicePixelRatio || 1);
    const gridSize = 20;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;

    for (let x = 0; x < width; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
    }

    for (let y = 0; y < height; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }
}

// ==================== WebSocket Connection ====================

function connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    
    const qs = new URLSearchParams({
        session_id: state.clientId,
        username: state.username,
        color: state.userColor,
        role: state.role
    }).toString();
    
    const wsUrl = `${protocol}//${window.location.host}/ws/board/${roomName}/?${qs}`;

    state.ws = new WebSocket(wsUrl);

    state.ws.onopen = () => {
        console.log('[WebSocket] Connected');
        updateConnectionStatus(true);
    };

    state.ws.onclose = () => {
        console.log('[WebSocket] Disconnected - reconnecting...');
        updateConnectionStatus(false);
        setTimeout(connectWebSocket, 2000);
    };

    state.ws.onerror = (error) => {
        console.error('[WebSocket] Error:', error);
    };

    state.ws.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);
            handleMessage(data);
        } catch (e) {
            console.error('[WebSocket] Parse error:', e);
        }
    };
}

function updateConnectionStatus(connected) {
    const status = document.getElementById('connection-status');
    const statusText = status.querySelector('.status-text');
    statusText.textContent = connected ? 'Connected' : 'Disconnected';
    status.className = connected ? 'connection-status status-connected' : 'connection-status status-disconnected';
}

// ==================== Message Handler ====================

function handleMessage(data) {
    const type = data.type;

    if (type === 'client_id') {
        state.clientId = data.client_id;
        state.username = data.username;
        state.userColor = data.user_color;
        console.log('[WebSocket] Client ID:', state.clientId, 'Username:', state.username, 'Color:', state.userColor);

        // Add self to users map
        state.users.set(state.clientId, { username: state.username, color: state.userColor });

        updateUserBadge();
        addChatMessage('system', `Welcome to the whiteboard!`);
    } else if (type === 'draw') {
        handleRemoteDraw(data);
    } else if (type === 'clear') {
        handleRemoteClear(data);
    } else if (type === 'undo') {
        handleRemoteUndo(data);
    } else if (type === 'cursor_move') {
        handleRemoteCursor(data);
    } else if (type === 'user_joined') {
        handleUserJoined(data);
    } else if (type === 'user_left') {
        handleUserLeft(data);
    } else if (type === 'save_requested') {
        showToast('Someone requested to save the board', 'info');
    } else if (type === 'chat') {
        handleRemoteChat(data);
    } else if (type === 'sticky_created') {
        handleRemoteStickyCreate(data);
    } else if (type === 'sticky_moved') {
        handleRemoteStickyMove(data);
    } else if (type === 'sticky_deleted') {
        handleRemoteStickyDelete(data);
    }
}

function handleRemoteDraw(data) {
    // Skip own messages (double-check, consumer already filters)
    if (data.sender_id === state.clientId) {
        return;
    }

    const shapeId = data.shape_id;
    if (!shapeId) return;

    // Store shape with all properties for all shape types
    const shape = {
        shape_id: shapeId,
        shape_type: data.shape_type,
        // For rectangle, circle, line
        x: data.x || 0,
        y: data.y || 0,
        width: data.width || 0,
        height: data.height || 0,
        start_x: data.start_x || 0,
        start_y: data.start_y || 0,
        end_x: data.end_x || 0,
        end_y: data.end_y || 0,
        // For freehand
        points: data.points || [],
        // Common
        color: data.color,
        stroke_width: data.stroke_width || 2,
    };

    state.shapes.set(shapeId, shape);
    state.shapeOrder.push(shapeId);

    // Direct redraw instead of requestRedraw for faster update
    redraw();
}

function handleRemoteClear(data) {
    if (data.sender_id === state.clientId) return;
    state.shapes.clear();
    state.shapeOrder = [];
    requestRedraw();
    showToast('Board cleared by another user', 'info');
}

function handleRemoteUndo(data) {
    if (data.sender_id === state.clientId) return;
    const shapeId = data.shape_id;
    if (shapeId && state.shapes.has(shapeId)) {
        state.shapes.delete(shapeId);
        state.shapeOrder = state.shapeOrder.filter(id => id !== shapeId);
        requestRedraw();
    }
}

function handleRemoteCursor(data) {
    if (data.sender_id === state.clientId) return;

    let cursor = state.remoteCursors.get(data.sender_id);
    if (!cursor) {
        cursor = document.createElement('div');
        cursor.className = 'remote-cursor';
        cursor.innerHTML = `
            <svg viewBox="0 0 24 24" fill="${data.user_color}">
                <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/>
            </svg>
            <span class="cursor-label">${data.username || 'User'}</span>
        `;
        document.getElementById('cursors-container').appendChild(cursor);
        state.remoteCursors.set(data.sender_id, cursor);
    }

    cursor.style.left = `${data.x}px`;
    cursor.style.top = `${data.y}px`;
}

function handleUserJoined(data) {
    // Don't add self to users list
    if (data.client_id === state.clientId) {
        return;
    }

    state.users.set(data.client_id, { username: data.username, color: data.user_color });
    updateUsersList();
    addChatMessage('system', `${data.username} joined the room`);
    showToast(`${data.username} joined`, 'success');
}

function handleUserLeft(data) {
    state.users.delete(data.client_id);
    const cursor = state.remoteCursors.get(data.client_id);
    if (cursor) {
        cursor.remove();
        state.remoteCursors.delete(data.client_id);
    }
    updateUsersList();
    addChatMessage('system', `${data.username || 'A user'} left the room`);
    showToast(`${data.username || 'User'} left`, 'info');
}

function handleRemoteChat(data) {
    if (data.sender_id === state.clientId) {
        return;
    }
    addChatMessage('user', data.message, data.user, data.timestamp);
}

function handleRemoteStickyCreate(data) {
    if (data.sender_id === state.clientId) return;

    const noteId = data.note_id;
    const note = document.createElement('div');
    note.className = 'sticky-note';
    note.dataset.noteId = noteId;
    note.style.left = `${data.x}px`;
    note.style.top = `${data.y}px`;
    note.style.background = data.color || getRandomStickyColor();

    note.innerHTML = `
        <div class="sticky-note-header">
            <button class="sticky-note-delete" title="Delete note">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"/>
                    <line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
            </button>
        </div>
        <div class="sticky-note-content" contenteditable="true" placeholder="Type your note...">${data.text || ''}</div>
        <div class="sticky-note-color-picker">
            <div class="sticky-note-color" style="background: #fef3c7;" data-color="#fef3c7"></div>
            <div class="sticky-note-color" style="background: #bbf7d0;" data-color="#bbf7d0"></div>
            <div class="sticky-note-color" style="background: #bfdbfe;" data-color="#bfdbfe"></div>
            <div class="sticky-note-color" style="background: #fbcfe8;" data-color="#fbcfe8"></div>
            <div class="sticky-note-color" style="background: #fed7aa;" data-color="#fed7aa"></div>
        </div>
    `;

    // Delete button
    note.querySelector('.sticky-note-delete').addEventListener('click', () => {
        note.remove();
        state.stickyNotes.delete(noteId);
        sendStickyDelete(noteId);
    });

    // Color picker
    note.querySelectorAll('.sticky-note-color').forEach(colorBtn => {
        colorBtn.addEventListener('click', () => {
            note.style.background = colorBtn.dataset.color;
        });
    });

    // Drag functionality
    let isDragging = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    note.addEventListener('mousedown', (e) => {
        if (e.target.classList.contains('sticky-note-delete') || e.target.classList.contains('sticky-note-color')) return;
        isDragging = true;
        dragOffsetX = e.clientX - note.offsetLeft;
        dragOffsetY = e.clientY - note.offsetTop;
        note.style.zIndex = 1000;
    });

    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        note.style.left = `${e.clientX - dragOffsetX}px`;
        note.style.top = `${e.clientY - dragOffsetY}px`;
    });

    document.addEventListener('mouseup', () => {
        if (isDragging) {
            isDragging = false;
            note.style.zIndex = 500;
            sendStickyMove(noteId, note.offsetLeft, note.offsetTop);
        }
    });

    document.getElementById('whiteboard').parentElement.appendChild(note);
    state.stickyNotes.set(noteId, { note, x: data.x, y: data.y });
}

function handleRemoteStickyMove(data) {
    if (data.sender_id === state.clientId) return;

    const stickyData = state.stickyNotes.get(data.note_id);
    if (stickyData) {
        stickyData.note.style.left = `${data.x}px`;
        stickyData.note.style.top = `${data.y}px`;
    }
}

function handleRemoteStickyDelete(data) {
    if (data.sender_id === state.clientId) return;

    const stickyData = state.stickyNotes.get(data.note_id);
    if (stickyData) {
        stickyData.note.remove();
        state.stickyNotes.delete(data.note_id);
    }
}

function updateUsersList() {
    const container = document.getElementById('team-members-container');
    const countEl = document.getElementById('member-count');
    const activeContainer = document.getElementById('active-users-container');

    container.innerHTML = '';
    activeContainer.innerHTML = '';

    // Add all users from the map (including self)
    state.users.forEach((user, id) => {
        const isSelf = id === state.clientId;
        const member = createMemberElement(user.username, user.color, isSelf);
        container.appendChild(member);

        const avatar = createAvatar(user.username, user.color, isSelf ? 'You' : user.username);
        activeContainer.appendChild(avatar);
    });

    const total = state.users.size;
    countEl.textContent = `${total} online`;
}

function createMemberElement(username, color, isSelf) {
    const member = document.createElement('div');
    member.className = 'team-member';
    member.innerHTML = `
        <div class="team-member-avatar" style="background: ${color}">
            ${username.charAt(0).toUpperCase()}
        </div>
        <div class="team-member-info">
            <div class="team-member-name">${isSelf ? username + ' (You)' : username}</div>
            <div class="team-member-status">Online</div>
        </div>
        <div class="team-member-indicator"></div>
    `;
    return member;
}

function createAvatar(username, color, tooltip = '') {
    const avatar = document.createElement('div');
    avatar.className = 'user-avatar';
    avatar.style.background = color;
    avatar.textContent = username.charAt(0).toUpperCase();
    avatar.title = tooltip || username;
    return avatar;
}

function updateUserBadge() {
    updateUsersList();
}

// ==================== Sticky Notes ====================

function createStickyNote(x, y, text = '') {
    console.log('[createStickyNote] Creating at:', x, y, 'text:', text);
    const noteId = `sticky_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const note = document.createElement('div');
    note.className = 'sticky-note';
    note.dataset.noteId = noteId;
    note.style.left = `${x}px`;
    note.style.top = `${y}px`;
    note.style.background = getRandomStickyColor();
    console.log('[createStickyNote] Note element created:', note);

    note.innerHTML = `
        <div class="sticky-note-header">
            <button class="sticky-note-delete" title="Delete note">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"/>
                    <line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
            </button>
        </div>
        <div class="sticky-note-content" contenteditable="true" placeholder="Type your note...">${text}</div>
        <div class="sticky-note-color-picker">
            <div class="sticky-note-color" style="background: #fef3c7;" data-color="#fef3c7"></div>
            <div class="sticky-note-color" style="background: #bbf7d0;" data-color="#bbf7d0"></div>
            <div class="sticky-note-color" style="background: #bfdbfe;" data-color="#bfdbfe"></div>
            <div class="sticky-note-color" style="background: #fbcfe8;" data-color="#fbcfe8"></div>
            <div class="sticky-note-color" style="background: #fed7aa;" data-color="#fed7aa"></div>
        </div>
    `;

    // Delete button
    note.querySelector('.sticky-note-delete').addEventListener('click', () => {
        note.remove();
        state.stickyNotes.delete(noteId);
        sendStickyDelete(noteId);
    });

    // Color picker
    note.querySelectorAll('.sticky-note-color').forEach(colorBtn => {
        colorBtn.addEventListener('click', () => {
            note.style.background = colorBtn.dataset.color;
        });
    });

    // Drag functionality
    let isDragging = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    note.addEventListener('mousedown', (e) => {
        if (e.target.classList.contains('sticky-note-delete') || e.target.classList.contains('sticky-note-color')) return;
        isDragging = true;
        dragOffsetX = e.clientX - note.offsetLeft;
        dragOffsetY = e.clientY - note.offsetTop;
        note.style.zIndex = 1000;
    });

    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        note.style.left = `${e.clientX - dragOffsetX}px`;
        note.style.top = `${e.clientY - dragOffsetY}px`;
    });

    document.addEventListener('mouseup', () => {
        if (isDragging) {
            isDragging = false;
            note.style.zIndex = 500;
            sendStickyMove(noteId, note.offsetLeft, note.offsetTop);
        }
    });

    const canvasParent = document.getElementById('whiteboard').parentElement;
    console.log('[createStickyNote] Canvas parent:', canvasParent);
    canvasParent.appendChild(note);
    state.stickyNotes.set(noteId, { note, x, y });
    console.log('[createStickyNote] Note added to DOM, stickyNotes map size:', state.stickyNotes.size);

    // Send to others
    sendStickyCreate(noteId, x, y, text, note.style.background);
    console.log('[createStickyNote] Done');
}

function getRandomStickyColor() {
    const colors = ['#fef3c7', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa', '#e9d5ff'];
    return colors[Math.floor(Math.random() * colors.length)];
}

function sendStickyCreate(noteId, x, y, text, color) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({
            action: 'sticky_create',
            note_id: noteId,
            x, y, text, color
        }));
    }
}

function sendStickyMove(noteId, x, y) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({
            action: 'sticky_move',
            note_id: noteId,
            x, y
        }));
    }
}

function sendStickyDelete(noteId) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({
            action: 'sticky_delete',
            note_id: noteId
        }));
    }
}

// ==================== Chat Functions ====================

function addChatMessage(type, text, author = '', timestamp = null) {
    const container = document.getElementById('chat-messages');
    const message = document.createElement('div');
    message.className = `chat-message ${type}`;

    const time = timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (type === 'system') {
        message.innerHTML = `
            <span class="chat-time">${time}</span>
            <span class="chat-text">${text}</span>
        `;
    } else {
        message.innerHTML = `
            <div class="chat-meta">
                <span class="chat-author">${author}</span>
                <span class="chat-time">${time}</span>
            </div>
            <span class="chat-text">${text}</span>
        `;
    }

    container.appendChild(message);
    container.scrollTop = container.scrollHeight;
}

// ==================== Send Functions ====================

function sendDrawData(shapeData) {
    console.log('[sendDrawData] Sending:', { action: 'draw', ...shapeData });
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        const message = JSON.stringify({ action: 'draw', ...shapeData });
        state.ws.send(message);
        console.log('[sendDrawData] Sent successfully');
    } else {
        console.warn('[sendDrawData] WebSocket not connected. ReadyState:', state.ws?.readyState);
    }
}

function sendClear() {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ action: 'clear' }));
    }
}

function sendUndo(shapeId) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ action: 'undo', shape_id: shapeId }));
    }
}

function sendCursorMove(x, y) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({
            action: 'cursor_move',
            x: Math.round(x),
            y: Math.round(y),
        }));
    }
}

function requestSave() {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ action: 'save_request' }));
    }
}

// ==================== Drawing Functions ====================

function drawShape(shape, isPreview = false) {
    const color = shape.color || '#000000';
    ctx.strokeStyle = color;
    ctx.fillStyle = 'transparent';
    ctx.lineWidth = shape.stroke_width || 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (shape.shape_type) {
        case 'rectangle':
            ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
            if (isPreview && state.selectedShapeId === shape.shape_id) {
                drawSelectionBox(shape.x, shape.y, shape.width, shape.height);
            }
            break;

        case 'circle':
            ctx.beginPath();
            const centerX = shape.x + shape.width / 2;
            const centerY = shape.y + shape.height / 2;
            const radiusX = Math.abs(shape.width / 2);
            const radiusY = Math.abs(shape.height / 2);
            ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, 2 * Math.PI);
            ctx.stroke();
            if (isPreview && state.selectedShapeId === shape.shape_id) {
                drawSelectionBox(shape.x, shape.y, shape.width, shape.height);
            }
            break;

        case 'line':
            ctx.beginPath();
            ctx.moveTo(shape.start_x, shape.start_y);
            ctx.lineTo(shape.end_x, shape.end_y);
            ctx.stroke();
            break;

        case 'text':
            ctx.font = `${shape.stroke_width ? shape.stroke_width * 10 : 20}px Inter, Arial`;
            ctx.fillStyle = color;
            ctx.fillText(shape.text || '', shape.x, shape.y);
            break;

        case 'freehand':
        case 'draw':  // Alias for freehand (from UI button)
            if (shape.points && shape.points.length > 1) {
                ctx.beginPath();
                ctx.moveTo(shape.points[0].x, shape.points[0].y);
                for (let i = 1; i < shape.points.length; i++) {
                    ctx.lineTo(shape.points[i].x, shape.points[i].y);
                }
                ctx.stroke();
            }
            break;
    }
}

function drawSelectionBox(x, y, width, height) {
    ctx.strokeStyle = '#00d9ff';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.strokeRect(x - 5, y - 5, width + 10, height + 10);
    ctx.setLineDash([]);

    ctx.fillStyle = '#00d9ff';
    ctx.beginPath();
    ctx.arc(x + width + 5, y + height + 5, 5, 0, Math.PI * 2);
    ctx.fill();
}

function redraw() {
    drawGrid();

    state.shapes.forEach((shape) => {
        const isSelected = state.selectedShapeId === shape.shape_id;
        drawShape(shape, isSelected);
    });
}

// ==================== Mouse Helpers ====================

function getMousePos(e) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };
}

function isPointInShape(x, y, shape) {
    if (shape.shape_type === 'rectangle' || shape.shape_type === 'circle') {
        return x >= shape.x && x <= shape.x + shape.width &&
               y >= shape.y && y <= shape.y + shape.height;
    } else if (shape.shape_type === 'line') {
        const dist = pointToLineDistance(x, y, shape.start_x, shape.start_y, shape.end_x, shape.end_y);
        return dist < 10;
    } else if (shape.shape_type === 'text') {
        return x >= shape.x && x <= shape.x + 100 && y >= shape.y - 20 && y <= shape.y;
    } else if (shape.shape_type === 'freehand') {
        for (let point of shape.points) {
            if (Math.abs(point.x - x) < 10 && Math.abs(point.y - y) < 10) {
                return true;
            }
        }
        return false;
    }
    return false;
}

function pointToLineDistance(px, py, x1, y1, x2, y2) {
    const A = px - x1;
    const B = py - y1;
    const C = x2 - x1;
    const D = y2 - y1;

    const dot = A * C + B * D;
    const lenSq = C * C + D * D;
    let param = -1;

    if (lenSq !== 0) param = dot / lenSq;

    let xx, yy;

    if (param < 0) {
        xx = x1;
        yy = y1;
    } else if (param > 1) {
        xx = x2;
        yy = y2;
    } else {
        xx = x1 + param * C;
        yy = y1 + param * D;
    }

    const dx = px - xx;
    const dy = py - yy;
    return Math.sqrt(dx * dx + dy * dy);
}

function findShapeAtPoint(x, y) {
    for (let i = state.shapeOrder.length - 1; i >= 0; i--) {
        const shapeId = state.shapeOrder[i];
        const shape = state.shapes.get(shapeId);
        if (shape && isPointInShape(x, y, shape)) {
            return shape;
        }
    }
    return null;
}

// ==================== Tool Selection ====================

document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.tool-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.currentTool = btn.dataset.tool;
        state.selectedShapeId = null;
    });
});

// ==================== Color Picker ====================

document.getElementById('color-picker').addEventListener('input', (e) => {
    state.currentColor = e.target.value;
});

document.querySelectorAll('.color-swatch').forEach((swatch) => {
    swatch.addEventListener('click', () => {
        document.querySelectorAll('.color-swatch').forEach((s) => s.classList.remove('active'));
        swatch.classList.add('active');
        state.currentColor = swatch.dataset.color;
        document.getElementById('color-picker').value = swatch.dataset.color;
    });
});

// ==================== Stroke Width ====================

document.getElementById('stroke-width').addEventListener('input', (e) => {
    state.strokeWidth = parseInt(e.target.value);
    document.getElementById('stroke-width-value').textContent = e.target.value;
});

// ==================== Actions ====================

document.getElementById('clear-btn').addEventListener('click', () => {
    if (confirm('Clear the entire board?')) {
        state.shapes.clear();
        state.shapeOrder = [];
        state.selectedShapeId = null;
        redraw();
        sendClear();
    }
});

document.getElementById('undo-btn').addEventListener('click', undoLastAction);

function undoLastAction() {
    if (state.shapeOrder.length === 0) return;
    const lastShapeId = state.shapeOrder.pop();
    state.shapes.delete(lastShapeId);
    sendUndo(lastShapeId);
    redraw();
}

document.getElementById('save-btn').addEventListener('click', saveBoard);
document.getElementById('load-btn').addEventListener('click', loadBoard);

async function saveBoard() {
    requestSave();
    const shapes = Array.from(state.shapes.values());

    try {
        const response = await fetch(`/api/${roomName}/save/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ shapes }),
        });
        const result = await response.json();
        if (result.success) {
            showToast('Board saved successfully!', 'success');
        } else {
            showToast('Failed to save board', 'error');
        }
    } catch (error) {
        showToast('Error saving board', 'error');
    }
}

async function loadBoard() {
    try {
        const response = await fetch(`/api/${roomName}/load/`);
        const result = await response.json();

        if (result.success) {
            state.shapes.clear();
            state.shapeOrder = [];

            result.shapes.forEach(shape => {
                state.shapes.set(shape.shape_id, shape);
                state.shapeOrder.push(shape.shape_id);
            });

            redraw();
            showToast(`Loaded ${result.shapes.length} shapes`, 'success');
        }
    } catch (error) {
        showToast('Error loading board', 'error');
    }
}

// ==================== Share/Export Modals ====================

document.getElementById('invite-btn').addEventListener('click', showShareModal);
document.getElementById('export-btn').addEventListener('click', showExportModal);

async function showShareModal() {
    const modal = document.getElementById('share-modal');
    const linkInput = document.getElementById('share-link');
    const qrContainer = document.getElementById('qr-code-container');

    linkInput.value = roomUrl;
    qrContainer.innerHTML = '';

    // Generate QR code
    try {
        const qrCodeDataUrl = await QRCode.toDataURL(roomUrl, {
            width: 180,
            margin: 2,
            color: {
                dark: '#000000',
                light: '#ffffff'
            }
        });
        const qrImg = document.createElement('img');
        qrImg.src = qrCodeDataUrl;
        qrImg.alt = 'QR Code';
        qrImg.style.width = '180px';
        qrImg.style.height = '180px';
        qrContainer.appendChild(qrImg);
    } catch (err) {
        console.error('[QR Code] Error:', err);
        qrContainer.innerHTML = '<p style="color: #ef4444; font-size: 12px;">Failed to generate QR code</p>';
    }

    modal.classList.remove('hidden');
}

function showExportModal() {
    const modal = document.getElementById('export-modal');
    modal.classList.remove('hidden');
}

document.getElementById('copy-link-btn').addEventListener('click', () => {
    const linkInput = document.getElementById('share-link');
    linkInput.select();
    navigator.clipboard.writeText(linkInput.value);
    showToast('Link copied to clipboard!', 'success');
});

document.getElementById('close-modal-btn').addEventListener('click', () => {
    document.getElementById('share-modal').classList.add('hidden');
});

document.getElementById('close-export-modal-btn').addEventListener('click', () => {
    document.getElementById('export-modal').classList.add('hidden');
});

// ==================== Export Functions ====================

document.getElementById('export-png').addEventListener('click', exportAsPNG);
document.getElementById('export-svg').addEventListener('click', exportAsSVG);
document.getElementById('export-json').addEventListener('click', exportAsJSON);
document.getElementById('export-pdf').addEventListener('click', exportAsPDF);

function exportAsPNG() {
    showToast('Generating PNG...', 'info');

    // Temporarily hide sticky notes and cursors
    const stickyNotes = document.querySelectorAll('.sticky-note');
    const cursorsContainer = document.getElementById('cursors-container');
    const originalDisplay = cursorsContainer.style.display;

    stickyNotes.forEach(note => note.style.display = 'none');
    cursorsContainer.style.display = 'none';

    // Redraw without selection boxes
    const selectedId = state.selectedShapeId;
    state.selectedShapeId = null;
    redraw();

    // Create a canvas with the drawing
    const exportCanvas = document.createElement('canvas');
    const ctx = exportCanvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;

    // Get full canvas size
    const width = canvas.width;
    const height = canvas.height;

    exportCanvas.width = width;
    exportCanvas.height = height;

    // Draw white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Draw grid (optional - can be removed)
    drawGridOnContext(ctx, width, height);

    // Draw all shapes
    state.shapes.forEach(shape => {
        drawShapeOnContext(ctx, shape);
    });

    // Restore state
    state.selectedShapeId = selectedId;
    redraw();

    stickyNotes.forEach(note => note.style.display = 'block');
    cursorsContainer.style.display = originalDisplay;

    // Download
    exportCanvas.toBlob(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `whiteboard-${roomName}.png`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('PNG downloaded!', 'success');
    }, 'image/png');
}

function drawGridOnContext(ctx, width, height) {
    const gridSize = 20;
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;

    for (let x = 0; x < width; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
    }

    for (let y = 0; y < height; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }
}

function drawShapeOnContext(ctx, shape) {
    const color = shape.color || '#000000';
    ctx.strokeStyle = color;
    ctx.fillStyle = 'transparent';
    ctx.lineWidth = shape.stroke_width || 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (shape.shape_type) {
        case 'rectangle':
            ctx.strokeRect(shape.x, shape.y, shape.width, shape.height);
            break;
        case 'circle':
            ctx.beginPath();
            const centerX = shape.x + shape.width / 2;
            const centerY = shape.y + shape.height / 2;
            const radiusX = Math.abs(shape.width / 2);
            const radiusY = Math.abs(shape.height / 2);
            ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, 2 * Math.PI);
            ctx.stroke();
            break;
        case 'line':
            ctx.beginPath();
            ctx.moveTo(shape.start_x, shape.start_y);
            ctx.lineTo(shape.end_x, shape.end_y);
            ctx.stroke();
            break;
        case 'text':
            ctx.font = `${shape.stroke_width ? shape.stroke_width * 10 : 20}px Inter, Arial`;
            ctx.fillStyle = color;
            ctx.fillText(shape.text || '', shape.x, shape.y);
            break;
        case 'freehand':
        case 'draw':  // Alias for freehand (from UI button)
            if (shape.points && shape.points.length > 1) {
                ctx.beginPath();
                ctx.moveTo(shape.points[0].x, shape.points[0].y);
                for (let i = 1; i < shape.points.length; i++) {
                    ctx.lineTo(shape.points[i].x, shape.points[i].y);
                }
                ctx.stroke();
            }
            break;
    }
}

function exportAsSVG() {
    showToast('Generating SVG...', 'info');

    let svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}">`;
    svgContent += `<rect width="100%" height="100%" fill="#ffffff"/>`;

    state.shapes.forEach(shape => {
        svgContent += shapeToSVG(shape);
    });

    svgContent += `</svg>`;

    const blob = new Blob([svgContent], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whiteboard-${roomName}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('SVG downloaded!', 'success');
}

function shapeToSVG(shape) {
    const color = shape.color || '#000000';
    const strokeWidth = shape.stroke_width || 2;

    switch (shape.shape_type) {
        case 'rectangle':
            return `<rect x="${shape.x}" y="${shape.y}" width="${shape.width}" height="${shape.height}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" rx="2"/>`;
        case 'circle':
            const centerX = shape.x + shape.width / 2;
            const centerY = shape.y + shape.height / 2;
            const rx = Math.abs(shape.width / 2);
            const ry = Math.abs(shape.height / 2);
            return `<ellipse cx="${centerX}" cy="${centerY}" rx="${rx}" ry="${ry}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"/>`;
        case 'line':
            return `<line x1="${shape.start_x}" y1="${shape.start_y}" x2="${shape.end_x}" y2="${shape.end_y}" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round"/>`;
        case 'text':
            return `<text x="${shape.x}" y="${shape.y}" font-family="Inter, Arial" font-size="${shape.stroke_width ? shape.stroke_width * 10 : 20}" fill="${color}">${escapeXml(shape.text || '')}</text>`;
        case 'freehand':
            if (shape.points && shape.points.length > 1) {
                let path = `<path d="M ${shape.points[0].x} ${shape.points[0].y}`;
                for (let i = 1; i < shape.points.length; i++) {
                    path += ` L ${shape.points[i].x} ${shape.points[i].y}`;
                }
                path += `" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`;
                return path;
            }
            return '';
        default:
            return '';
    }
}

function escapeXml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function exportAsJSON() {
    const data = {
        room: roomName,
        exportedAt: new Date().toISOString(),
        shapes: Array.from(state.shapes.values()),
        stickyNotes: Array.from(state.stickyNotes.entries()).map(([id, data]) => ({
            id,
            x: data.note.offsetLeft,
            y: data.note.offsetTop,
            content: data.note.querySelector('.sticky-note-content')?.textContent || '',
            color: data.note.style.background
        }))
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `whiteboard-${roomName}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON downloaded!', 'success');
}

function exportAsPDF() {
    showToast('Generating PDF...', 'info');

    // Create canvas for PDF
    const exportCanvas = document.createElement('canvas');
    const ctx = exportCanvas.getContext('2d');
    const dpr = 2; // Higher quality for PDF

    const width = canvas.width;
    const height = canvas.height;

    exportCanvas.width = width * dpr;
    exportCanvas.height = height * dpr;

    ctx.scale(dpr, dpr);

    // Draw white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    // Draw grid
    drawGridOnContext(ctx, width, height);

    // Draw all shapes
    state.shapes.forEach(shape => {
        drawShapeOnContext(ctx, shape);
    });

    // Convert to PDF using simple approach
    exportCanvas.toBlob(blob => {
        const imgData = URL.createObjectURL(blob);

        // Create a simple PDF with the image
        const pdfWidth = 297; // A4 width in mm
        const pdfHeight = 210; // A4 height in mm
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = pdfWidth * 10; // Higher DPI
            canvas.height = pdfHeight * 10;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Scale image to fit PDF
            const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
            const w = img.width * scale;
            const h = img.height * scale;
            const x = (canvas.width - w) / 2;
            const y = (canvas.height - h) / 2;

            ctx.drawImage(img, x, y, w, h);

            canvas.toBlob(pdfBlob => {
                const pdfUrl = URL.createObjectURL(pdfBlob);
                const a = document.createElement('a');
                a.href = pdfUrl;
                a.download = `whiteboard-${roomName}.pdf`;
                a.click();
                URL.revokeObjectURL(pdfUrl);
                URL.revokeObjectURL(imgData);
                showToast('PDF downloaded!', 'success');
            }, 'image/png');
        };
        img.src = imgData;
    }, 'image/png');
}

// ==================== Chat ====================

const chatInput = document.getElementById('chat-input');
const chatSendBtn = document.getElementById('chat-send-btn');

function sendChatMessage() {
    const text = chatInput.value.trim();
    if (text && state.ws && state.ws.readyState === WebSocket.OPEN) {
        // Add own message immediately
        const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        addChatMessage('user', text, state.username || 'You', time);
        chatInput.value = '';

        // Send to WebSocket
        state.ws.send(JSON.stringify({
            action: 'chat',
            message: text,
        }));
    }
}

chatSendBtn.addEventListener('click', sendChatMessage);
chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        sendChatMessage();
    }
});

// ==================== Pointer Events (Trackpad Friendly) ====================

// Cursor throttling - send position every 16ms (1 frame at 60fps)
let lastCursorSend = 0;
const CURSOR_THROTTLE = 16;

// Drawing state
let isDrawing = false;
let currentPointerId = null;

canvas.addEventListener('pointerdown', (e) => {
    console.log('[Pointer] pointerdown - tool:', state.currentTool, 'button:', e.button);

    // Only handle left click / primary pointer
    if (e.button !== 0) return;

    const pos = getMousePos(e);
    console.log('[Pointer] pointerdown position:', pos);

    // Text tool — handle BEFORE pointer capture so input overlay works
    if (state.currentTool === 'text') {
        showTextInput(pos.x, pos.y);
        return;
    }

    // Capture pointer for smooth tracking
    canvas.setPointerCapture(e.pointerId);
    currentPointerId = e.pointerId;

    if (state.currentTool === 'select') {
        handleSelectMouseDown(pos);
        return;
    }

    if (state.currentTool === 'eraser') {
        isDrawing = true;
        const shape = findShapeAtPoint(pos.x, pos.y);
        if (shape) {
            state.shapes.delete(shape.shape_id);
            state.shapeOrder = state.shapeOrder.filter(id => id !== shape.shape_id);
            sendUndo(shape.shape_id);
            redraw();
        }
        return;
    }

    if (state.currentTool === 'freehand' || state.currentTool === 'draw') {
        isDrawing = true;
        state.freehandPoints = [pos];
        state.currentShapeId = generateShapeId();
        console.log('[Pointer] Starting freehand draw, shapeId:', state.currentShapeId);
        return;
    }

    if (state.currentTool === 'sticky') {
        console.log('[Pointer] Creating sticky note at:', pos);
        createStickyNote(pos.x, pos.y, '');
        return;
    }

    // Rectangle, Circle, Line tools
    isDrawing = true;
    state.startX = pos.x;
    state.startY = pos.y;
    state.currentShapeId = generateShapeId();
    console.log('[Pointer] Starting shape draw:', state.currentShapeId, 'tool:', state.currentTool);
});

canvas.addEventListener('pointermove', (e) => {
    // Only process if this is the active pointer
    if (currentPointerId !== null && e.pointerId !== currentPointerId) return;

    const pos = getMousePos(e);

    // Send cursor position (throttled) - only when not drawing
    if (!isDrawing) {
        const now = Date.now();
        if (now - lastCursorSend > CURSOR_THROTTLE) {
            sendCursorMove(pos.x, pos.y);
            lastCursorSend = now;
        }
    }

    if (state.currentTool === 'select') {
        handleSelectMouseMove(pos);
        return;
    }

    // Only draw if pointer is pressed
    if (!isDrawing) return;

    if (state.currentTool === 'eraser') {
        const shape = findShapeAtPoint(pos.x, pos.y);
        if (shape) {
            state.shapes.delete(shape.shape_id);
            state.shapeOrder = state.shapeOrder.filter(id => id !== shape.shape_id);
            sendUndo(shape.shape_id);
            redraw();
        }
        return;
    }

    console.log('[Pointer] pointermove - drawing:', isDrawing, 'shape:', state.currentShapeId);

    if (state.currentTool === 'freehand' || state.currentTool === 'draw') {
        state.freehandPoints.push(pos);
        redraw();

        // Draw current stroke
        if (state.freehandPoints.length > 1) {
            ctx.strokeStyle = state.currentColor;
            ctx.lineWidth = state.strokeWidth;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(state.freehandPoints[0].x, state.freehandPoints[0].y);
            for (let i = 1; i < state.freehandPoints.length; i++) {
                ctx.lineTo(state.freehandPoints[i].x, state.freehandPoints[i].y);
            }
            ctx.stroke();
        }
        return;
    }

    if (state.currentShapeId) {
        redraw();

        if (state.currentTool === 'line') {
            drawShape({
                shape_type: 'line',
                start_x: state.startX,
                start_y: state.startY,
                end_x: pos.x,
                end_y: pos.y,
                color: state.currentColor,
                stroke_width: state.strokeWidth,
            });
        } else {
            drawShape({
                shape_type: state.currentTool,
                x: state.startX,
                y: state.startY,
                width: pos.x - state.startX,
                height: pos.y - state.startY,
                color: state.currentColor,
                stroke_width: state.strokeWidth,
            });
        }
    }
});

canvas.addEventListener('pointerup', (e) => {
    console.log('[Pointer] pointerup');

    // Only handle the active pointer
    if (currentPointerId !== null && e.pointerId !== currentPointerId) return;

    // Release pointer capture
    canvas.releasePointerCapture(e.pointerId);
    currentPointerId = null;

    const pos = getMousePos(e);

    if (state.currentTool === 'select') {
        handleSelectMouseUp(pos);
        return;
    }

    if (state.currentTool === 'eraser') {
        isDrawing = false;
        return;
    }

    if (state.currentTool === 'freehand' || state.currentTool === 'draw') {
        if (isDrawing && state.freehandPoints.length > 1) {
            const shape = {
                shape_id: state.currentShapeId,
                shape_type: state.currentTool,
                points: [...state.freehandPoints],
                color: state.currentColor,
                stroke_width: state.strokeWidth,
            };
            state.shapes.set(state.currentShapeId, shape);
            state.shapeOrder.push(state.currentShapeId);
            redraw();
            sendDrawData({
                shape_id: state.currentShapeId,
                shape_type: state.currentTool,
                points: state.freehandPoints,
                color: state.currentColor,
                stroke_width: state.strokeWidth,
            });
            console.log('[Pointer] Freehand stroke saved');
        }
        isDrawing = false;
        state.freehandPoints = [];
        state.currentShapeId = null;
        return;
    }

    if (!isDrawing) return;
    isDrawing = false;

    if (state.currentShapeId) {
        const shape = {
            shape_id: state.currentShapeId,
            shape_type: state.currentTool,
            x: state.startX,
            y: state.startY,
            width: pos.x - state.startX,
            height: pos.y - state.startY,
            color: state.currentColor,
            stroke_width: state.strokeWidth,
        };

        if (state.currentTool === 'line') {
            shape.start_x = state.startX;
            shape.start_y = state.startY;
            shape.end_x = pos.x;
            shape.end_y = pos.y;
        }

        state.shapes.set(state.currentShapeId, shape);
        state.shapeOrder.push(state.currentShapeId);
        redraw();
        sendDrawData(shape);
    }

    state.currentShapeId = null;
});

function handleSelectMouseDown(pos) {
    const shape = findShapeAtPoint(pos.x, pos.y);
    if (shape) {
        state.selectedShapeId = shape.shape_id;
        state.isDragging = true;
        state.dragOffsetX = pos.x - (shape.x || shape.start_x);
        state.dragOffsetY = pos.y - (shape.y || shape.start_y);
        redraw();
    } else {
        state.selectedShapeId = null;
        redraw();
    }
}

function handleSelectMouseMove(pos) {
    if (state.isDragging && state.selectedShapeId) {
        const shape = state.shapes.get(state.selectedShapeId);
        if (shape) {
            if (shape.shape_type === 'line') {
                const dx = pos.x - state.dragOffsetX;
                const dy = pos.y - state.dragOffsetY;
                shape.start_x += dx;
                shape.start_y += dy;
                shape.end_x += dx;
                shape.end_y += dy;
                state.dragOffsetX = pos.x;
                state.dragOffsetY = pos.y;
            } else {
                shape.x = pos.x - state.dragOffsetX;
                shape.y = pos.y - state.dragOffsetY;
            }
            redraw();
        }
    }
}

function handleSelectMouseUp(pos) {
    state.isDragging = false;
    state.isResizing = false;
}

// Handle pointer leaving canvas
canvas.addEventListener('pointercancel', (e) => {
    console.log('[Pointer] pointercancel');
    currentPointerId = null;
    isDrawing = false;
});

// Handle pointer leaving canvas
canvas.addEventListener('pointerleave', (e) => {
    console.log('[Pointer] pointerleave');
    if (currentPointerId === e.pointerId) {
        currentPointerId = null;
        isDrawing = false;
    }
});

// ==================== Inline Text Input ====================

let activeTextInput = null;

function showTextInput(canvasX, canvasY) {
    // Remove any existing text input
    if (activeTextInput) {
        commitTextInput();
    }

    // Get canvas position on page
    const canvasRect = canvas.getBoundingClientRect();
    const pageX = canvasRect.left + canvasX;
    const pageY = canvasRect.top + canvasY;

    // Calculate font size from stroke width
    const fontSize = state.strokeWidth ? state.strokeWidth * 10 : 20;

    // Create input element
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'canvas-text-input';
    input.placeholder = 'Type here...';
    input.style.cssText = `
        position: fixed;
        left: ${pageX}px;
        top: ${pageY - fontSize}px;
        font-size: ${fontSize}px;
        color: ${state.currentColor};
        font-family: Inter, Arial, sans-serif;
        font-weight: 600;
        background: rgba(0, 0, 0, 0.6);
        border: 2px solid var(--neon-lime, #bef264);
        border-radius: 6px;
        padding: 6px 12px;
        outline: none;
        min-width: 200px;
        z-index: 1000;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
        caret-color: #bef264;
    `;

    // Store data for later
    input._textX = canvasX;
    input._textY = canvasY;
    input._textColor = state.currentColor;
    input._textStrokeWidth = state.strokeWidth;

    // Commit on Enter
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            commitTextInput();
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            cancelTextInput();
        }
    });

    // Commit on click-away
    input.addEventListener('blur', () => {
        // Small delay to ensure we don't conflict with other click handlers
        setTimeout(() => commitTextInput(), 100);
    });

    document.body.appendChild(input);
    activeTextInput = input;

    // Auto-focus
    requestAnimationFrame(() => input.focus());
}

function commitTextInput() {
    if (!activeTextInput) return;
    const input = activeTextInput;
    activeTextInput = null;

    const text = input.value.trim();
    if (text) {
        const shapeId = generateShapeId();
        const shape = {
            shape_id: shapeId,
            shape_type: 'text',
            x: input._textX,
            y: input._textY,
            text: text,
            color: input._textColor,
            stroke_width: input._textStrokeWidth,
        };
        state.shapes.set(shapeId, shape);
        state.shapeOrder.push(shapeId);
        redraw();
        sendDrawData(shape);
        console.log('[Text] Created text shape:', shapeId, text);
    }

    input.remove();
}

function cancelTextInput() {
    if (!activeTextInput) return;
    const input = activeTextInput;
    activeTextInput = null;
    input.remove();
}

// ==================== Keyboard Shortcuts ====================

document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;

    const key = e.key.toLowerCase();

    if (e.ctrlKey || e.metaKey) {
        if (key === 'z') {
            e.preventDefault();
            undoLastAction();
            return;
        }
    }

    switch (key) {
        case 'v':
            selectTool('select');
            break;
        case 'r':
            selectTool('rectangle');
            break;
        case 'c':
            selectTool('circle');
            break;
        case 'l':
            selectTool('line');
            break;
        case 't':
            selectTool('text');
            break;
        case 'd':
            selectTool('freehand');
            break;
        case 's':
            selectTool('sticky');
            break;
        case ']':
            toggleDrawer();
            break;
        case 'delete':
        case 'backspace':
            if (state.selectedShapeId) {
                state.shapes.delete(state.selectedShapeId);
                state.shapeOrder = state.shapeOrder.filter(id => id !== state.selectedShapeId);
                state.selectedShapeId = null;
                redraw();
            }
            break;
    }
});

function selectTool(tool) {
    state.currentTool = tool;
    document.querySelectorAll('.tool-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tool === tool);
    });
}

// ==================== Drawer Toggle ====================

const sidebarRight = document.getElementById('sidebar-right');
const sidebarLeft = document.querySelector('.sidebar-left');
const canvasContainer = document.querySelector('.canvas-container');
const drawerToggleBtn = document.getElementById('drawer-toggle-btn');
const drawerCloseBtn = document.getElementById('drawer-close-btn');
const drawerOverlay = document.getElementById('drawer-overlay');

// Drawer state
let isDrawerOpen = false;

function openDrawer() {
    if (isDrawerOpen) return;
    isDrawerOpen = true;
    sidebarRight.classList.add('drawer-open');
    drawerOverlay.classList.add('active');
    drawerToggleBtn.classList.add('active');
    // Resize canvas after transition
    setTimeout(() => resizeCanvas(), 310);
}

function closeDrawer() {
    if (!isDrawerOpen) return;
    isDrawerOpen = false;
    sidebarRight.classList.remove('drawer-open');
    drawerOverlay.classList.remove('active');
    drawerToggleBtn.classList.remove('active');
    // Resize canvas after transition
    setTimeout(() => resizeCanvas(), 310);
}

function toggleDrawer() {
    if (isDrawerOpen) {
        closeDrawer();
    } else {
        openDrawer();
    }
}

// Toggle button in navbar
if (drawerToggleBtn) {
    drawerToggleBtn.addEventListener('click', toggleDrawer);
}

// Close button inside drawer
if (drawerCloseBtn) {
    drawerCloseBtn.addEventListener('click', closeDrawer);
}

// Overlay click to close
if (drawerOverlay) {
    drawerOverlay.addEventListener('click', closeDrawer);
}

// ESC key to close drawer
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isDrawerOpen) {
        closeDrawer();
    }
});

// Initialize canvas margins (left sidebar only, no right sidebar space reserved)
if (sidebarLeft) {
    canvasContainer.classList.add('with-left-sidebar');
}

// ==================== Initialize ====================

function initSession() {
    const sessionInfo = JSON.parse(localStorage.getItem('wb_session'));
    if (!sessionInfo) {
        document.getElementById('auth-overlay').classList.remove('hidden');
        
        document.getElementById('btn-host').addEventListener('click', () => createSession('host'));
        document.getElementById('btn-guest').addEventListener('click', () => createSession('guest'));
    } else {
        state.clientId = sessionInfo.sessionId;
        state.username = sessionInfo.username;
        state.userColor = sessionInfo.color;
        state.role = sessionInfo.role;
        
        applyRoleConstraints();
        connectWebSocket();
    }
}

function createSession(role) {
    const sessionId = `client_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const colors = ['#f44336', '#ff9800', '#4caf50', '#00d9ff', '#2196f3', '#9c27b0'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const username = (role === 'host' ? 'Host_' : 'Guest_') + Math.floor(Math.random() * 1000);
    
    const sessionInfo = { sessionId, username, color, role };
    localStorage.setItem('wb_session', JSON.stringify(sessionInfo));
    
    state.clientId = sessionId;
    state.username = username;
    state.userColor = color;
    state.role = role;
    
    document.getElementById('auth-overlay').classList.add('hidden');
    
    applyRoleConstraints();
    connectWebSocket();
}

function applyRoleConstraints() {
    if (state.role === 'guest') {
        const saveBtn = document.getElementById('save-btn');
        const clearBtn = document.getElementById('clear-btn');
        const loadBtn = document.getElementById('load-btn');
        if (saveBtn) saveBtn.style.display = 'none';
        if (clearBtn) clearBtn.style.display = 'none';
        if (loadBtn) loadBtn.style.display = 'none';
    }
}

document.getElementById('logout-btn')?.addEventListener('click', () => {
    localStorage.removeItem('wb_session');
    window.location.reload();
});

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
initSession();

console.log('[Whiteboard] Ready');
