import json
import logging
import random
import time
from urllib.parse import parse_qs
from channels.generic.websocket import AsyncWebsocketConsumer

logger = logging.getLogger(__name__)

# Random username prefixes and suffixes
USERNAME_PREFIXES = ['Cosmic', 'Swift', 'Bright', 'Clever', 'Quick', 'Bold', 'Calm', 'Eager', 'Fancy', 'Gentle', 'Jolly', 'Kind', 'Lively', 'Merry', 'Nice', 'Proud', 'Quiet', 'Rapid', 'Smart', 'Witty']
USERNAME_SUFFIXES = ['Panda', 'Eagle', 'Tiger', 'Wolf', 'Fox', 'Bear', 'Lion', 'Hawk', 'Shark', 'Owl', 'Cat', 'Dog', 'Fish', 'Bird', 'Deer', 'Elk', 'Lynx', 'Seal', 'Whale', 'Crane']

USER_COLORS = [
    '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7',
    '#DDA0DD', '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E9',
    '#F8B500', '#00CED1', '#FF69B4', '#32CD32', '#FFD700',
    '#FF7F50', '#6495ED', '#FF6347', '#40E0D0', '#EE82EE',
]


def generate_username():
    """Generate a random fun username"""
    prefix = random.choice(USERNAME_PREFIXES)
    suffix = random.choice(USERNAME_SUFFIXES)
    num = random.randint(1, 99)
    return f"{prefix}{suffix}{num}"


def generate_user_color():
    """Generate a random color for user"""
    return random.choice(USER_COLORS)


class WhiteboardConsumer(AsyncWebsocketConsumer):
    """
    WebSocket consumer for collaborative whiteboard.
    Features: draw, clear, undo, cursor tracking, user presence
    """

    async def connect(self):
        self.room_name = self.scope["url_route"]["kwargs"]["room_name"]
        self.room_group_name = f"whiteboard_{self.room_name}"

        query_string = self.scope.get('query_string', b'').decode()
        query_params = parse_qs(query_string)

        self.client_id = query_params.get('session_id', [self.channel_name])[0]
        self.username = query_params.get('username', [generate_username()])[0]
        self.user_color = query_params.get('color', [generate_user_color()])[0]
        self.role = query_params.get('role', ['guest'])[0]

        logger.info(f"Client connecting to room: {self.room_name}")

        # Join room group
        await self.channel_layer.group_add(self.room_group_name, self.channel_name)
        await self.accept()

        logger.info(f"Client {self.client_id} connected to room {self.room_name}")

        # Send client their ID and info
        await self.send(text_data=json.dumps({
            "type": "client_id",
            "client_id": self.client_id,
            "username": self.username,
            "user_color": self.user_color,
        }))

        # Notify others that a new user joined (with full info)
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "user_joined",
                "client_id": self.client_id,
                "username": self.username,
                "user_color": self.user_color,
            },
        )

    async def disconnect(self, close_code):
        logger.info(f"Client {self.client_id} disconnecting from room {self.room_name}")

        # Notify others that user left
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "user_left",
                "client_id": self.client_id,
            },
        )

        await self.channel_layer.group_discard(self.room_group_name, self.channel_name)

    async def receive(self, text_data):
        data = json.loads(text_data)
        action = data.get("action")

        if action == "draw":
            await self.handle_draw(data)
        elif action == "clear":
            await self.handle_clear()
        elif action == "undo":
            await self.handle_undo(data)
        elif action == "cursor_move":
            await self.handle_cursor_move(data)
        elif action == "save_request":
            await self.handle_save_request()
        elif action == "chat":
            await self.handle_chat(data)
        elif action == "sticky_create":
            await self.handle_sticky_create(data)
        elif action == "sticky_move":
            await self.handle_sticky_move(data)
        elif action == "sticky_delete":
            await self.handle_sticky_delete(data)

    async def handle_draw(self, data):
        """Broadcast drawing data to room group - optimized for minimal latency"""
        start_time = time.time()
        logger.info(f"[handle_draw] Received in {(time.time() - start_time)*1000:.2f}ms from {self.client_id}")

        # Pass through all shape data for all shape types
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "draw_event",
                "sender_id": self.client_id,
                "shape_type": data.get("shape_type"),
                "shape_id": data.get("shape_id"),
                # For rectangle, circle, line
                "x": data.get("x", 0),
                "y": data.get("y", 0),
                "width": data.get("width", 0),
                "height": data.get("height", 0),
                "start_x": data.get("start_x", 0),
                "start_y": data.get("start_y", 0),
                "end_x": data.get("end_x", 0),
                "end_y": data.get("end_y", 0),
                # For freehand
                "points": data.get("points", []),
                # Common
                "color": data.get("color"),
                "stroke_width": data.get("stroke_width", 2),
            },
        )
        logger.info(f"[handle_draw] Broadcasted in {(time.time() - start_time)*1000:.2f}ms")

    async def handle_clear(self):
        """Broadcast clear event to room group"""
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "clear_event",
                "sender_id": self.client_id,
            },
        )

    async def handle_undo(self, data):
        """Broadcast undo event to room group"""
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "undo_event",
                "sender_id": self.client_id,
                "shape_id": data.get("shape_id"),
            },
        )

    async def handle_cursor_move(self, data):
        """Broadcast cursor position to room group"""
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "cursor_move",
                "sender_id": self.client_id,
                "username": self.username,
                "user_color": self.user_color,
                "x": data.get("x"),
                "y": data.get("y"),
            },
        )

    async def handle_save_request(self):
        """Notify that someone requested a save"""
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "save_requested",
                "sender_id": self.client_id,
            },
        )

    async def handle_chat(self, data):
        """Broadcast chat message to room group"""
        from datetime import datetime
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "chat_message",
                "sender_id": self.client_id,
                "username": self.username or f"User{self.client_id[-6:]}",
                "message": data.get("message"),
                "timestamp": datetime.now().strftime("%H:%M"),
            },
        )

    async def draw_event(self, event):
        """Send drawing update to WebSocket - optimized for minimal latency"""
        start_time = time.time()

        # Skip own messages
        if event.get("sender_id") == self.client_id:
            return

        await self.send(text_data=json.dumps({
            "type": "draw",
            "sender_id": event.get("sender_id"),
            "shape_type": event.get("shape_type"),
            "shape_id": event.get("shape_id"),
            # For rectangle, circle, line
            "x": event.get("x", 0),
            "y": event.get("y", 0),
            "width": event.get("width", 0),
            "height": event.get("height", 0),
            "start_x": event.get("start_x", 0),
            "start_y": event.get("start_y", 0),
            "end_x": event.get("end_x", 0),
            "end_y": event.get("end_y", 0),
            # For freehand
            "points": event.get("points", []),
            # Common
            "color": event.get("color"),
            "stroke_width": event.get("stroke_width", 2),
        }))
        logger.info(f"[draw_event] Sent in {(time.time() - start_time)*1000:.2f}ms")

    async def clear_event(self, event):
        """Send clear event to WebSocket"""
        await self.send(text_data=json.dumps({
            "type": "clear",
            "sender_id": event.get("sender_id"),
        }))

    async def undo_event(self, event):
        """Send undo event to WebSocket"""
        await self.send(text_data=json.dumps({
            "type": "undo",
            "sender_id": event.get("sender_id"),
            "shape_id": event.get("shape_id"),
        }))

    async def cursor_move(self, event):
        """Send cursor movement to WebSocket"""
        await self.send(text_data=json.dumps({
            "type": "cursor_move",
            "sender_id": event.get("sender_id"),
            "username": event.get("username"),
            "user_color": event.get("user_color"),
            "x": event.get("x"),
            "y": event.get("y"),
        }))

    async def user_joined(self, event):
        """Notify about new user"""
        await self.send(text_data=json.dumps({
            "type": "user_joined",
            "client_id": event.get("client_id"),
            "username": event.get("username"),
            "user_color": event.get("user_color"),
        }))

    async def user_left(self, event):
        """Notify about user leaving"""
        await self.send(text_data=json.dumps({
            "type": "user_left",
            "client_id": event.get("client_id"),
            "username": event.get("username"),
        }))

    async def save_requested(self, event):
        """Notify about save request"""
        await self.send(text_data=json.dumps({
            "type": "save_requested",
            "sender_id": event.get("sender_id"),
        }))

    async def chat_message(self, event):
        """Send chat message to WebSocket"""
        await self.send(text_data=json.dumps({
            "type": "chat",
            "sender_id": event.get("sender_id"),
            "user": event.get("username"),
            "message": event.get("message"),
            "timestamp": event.get("timestamp"),
        }))

    async def handle_sticky_create(self, data):
        """Broadcast sticky note creation"""
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "sticky_created",
                "sender_id": self.client_id,
                "note_id": data.get("note_id"),
                "x": data.get("x"),
                "y": data.get("y"),
                "text": data.get("text"),
                "color": data.get("color"),
            },
        )

    async def handle_sticky_move(self, data):
        """Broadcast sticky note move"""
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "sticky_moved",
                "sender_id": self.client_id,
                "note_id": data.get("note_id"),
                "x": data.get("x"),
                "y": data.get("y"),
            },
        )

    async def handle_sticky_delete(self, data):
        """Broadcast sticky note deletion"""
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                "type": "sticky_deleted",
                "sender_id": self.client_id,
                "note_id": data.get("note_id"),
            },
        )

    async def sticky_created(self, event):
        """Send sticky note creation to WebSocket"""
        await self.send(text_data=json.dumps({
            "type": "sticky_created",
            "sender_id": event.get("sender_id"),
            "note_id": event.get("note_id"),
            "x": event.get("x"),
            "y": event.get("y"),
            "text": event.get("text"),
            "color": event.get("color"),
        }))

    async def sticky_moved(self, event):
        """Send sticky note move to WebSocket"""
        await self.send(text_data=json.dumps({
            "type": "sticky_moved",
            "sender_id": event.get("sender_id"),
            "note_id": event.get("note_id"),
            "x": event.get("x"),
            "y": event.get("y"),
        }))

    async def sticky_deleted(self, event):
        """Send sticky note deletion to WebSocket"""
        await self.send(text_data=json.dumps({
            "type": "sticky_deleted",
            "sender_id": event.get("sender_id"),
            "note_id": event.get("note_id"),
        }))
