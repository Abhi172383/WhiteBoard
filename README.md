<<<<<<< HEAD
# WhiteBoard
=======
# Real-Time Collaborative Whiteboard

A full-stack collaborative whiteboard application built with Django Channels and WebSockets.

## Features

- **Multi-user real-time collaboration** - Multiple users can draw simultaneously
- **Shapes**: Rectangle, Circle, Line
- **Text** - Add text annotations anywhere
- **Color picker** - Choose any color for your drawings
- **Room-based system** - No authentication required, just share the room URL
- **Instant sync** - All actions sync across users in real-time

## Tech Stack

- **Backend**: Django 5.0+ with Django Channels
- **Frontend**: HTML, CSS, Vanilla JavaScript (Canvas API)
- **Communication**: WebSockets via Django Channels
- **Channel Layer**: Redis

## Project Structure

```
whiteboard_project/
├── manage.py
├── requirements.txt
├── README.md
├── whiteboard_project/
│   ├── __init__.py
│   ├── settings.py
│   ├── urls.py
│   ├── asgi.py
│   └── wsgi.py
└── board/
    ├── __init__.py
    ├── consumers.py
    ├── routing.py
    ├── urls.py
    ├── views.py
    ├── models.py
    ├── static/
    │   └── board/
    │       ├── style.css
    │       └── whiteboard.js
    └── templates/
        └── board/
            └── room.html
```

## Installation

### 1. Prerequisites

Make sure you have the following installed:

- Python 3.10 or higher
- Redis server

### 2. Install Redis

**macOS:**
```bash
brew install redis
brew services start redis
```

**Linux (Ubuntu/Debian):**
```bash
sudo apt-get update
sudo apt-get install redis-server
sudo systemctl start redis-server
```

**Windows:**
Download from https://github.com/microsoftarchive/redis/releases
Or use WSL and follow Linux instructions.

### 3. Install Python Dependencies

```bash
cd whiteboard_project
pip install -r requirements.txt
```

### 4. Run Migrations

```bash
python manage.py migrate
```

### 5. Run the Development Server

```bash
python manage.py runserver
```

The application will be available at `http://localhost:8000`

## Usage

1. **Open the application** in your browser at `http://localhost:8000`
2. **Create or join a room** by navigating to a custom room URL:
   - Default room: `http://localhost:8000`
   - Custom room: `http://localhost:8000/my-room-name`
3. **Share the room URL** with others to collaborate
4. **Use the toolbar** to select tools:
   - **Select** (arrow) - Default cursor
   - **Rectangle** - Draw rectangles
   - **Circle** - Draw circles/ellipses
   - **Line** - Draw straight lines
   - **Text** - Add text annotations
5. **Pick a color** using the color picker
6. **Clear the board** with the Clear button

## How It Works

### WebSocket Communication

1. When a user joins a room, they connect to the WebSocket endpoint: `/ws/board/<room_name>/`
2. Users are grouped by room using Redis channel layers
3. Any drawing action is broadcast to all users in the same room
4. The consumer handles:
   - `connect` - Join the room group
   - `disconnect` - Leave the room group
   - `receive` - Process and broadcast drawing actions
   - `whiteboard_update` - Send updates to clients

### Drawing Sync

- Each shape/text gets a unique ID
- Actions are sent as JSON messages
- Remote updates are filtered by client ID to avoid duplicates
- The canvas is redrawn on every update

## Development

### Running with Daphne (ASGI Server)

For production-like testing:

```bash
daphne -b 0.0.0.0 -p 8000 whiteboard_project.asgi:application
```

### Testing Multiple Users

Open the same room URL in multiple browser windows/tabs to simulate multiple users.

## Troubleshooting

### Redis Connection Error

If you see Redis connection errors:

1. Make sure Redis is running:
   ```bash
   redis-cli ping  # Should return "PONG"
   ```

2. Check Redis is on the correct port (default: 6379)

3. Update Redis settings in `settings.py` if needed:
   ```python
   CHANNEL_LAYERS = {
       'default': {
           'BACKEND': 'channels_redis.core.RedisChannelLayer',
           'CONFIG': {
               'hosts': [('127.0.0.1', 6379)],
           },
       },
   }
   ```

### WebSocket Connection Failed

- Ensure you're running the ASGI application (not WSGI)
- Check that `daphne` is installed
- Verify the WebSocket URL in the frontend matches your server

## License

MIT License
>>>>>>> c31ebbe (phase1)
