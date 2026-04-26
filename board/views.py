import json
import random
import string
from django.shortcuts import render, redirect
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods
from .models import Room, SavedShape


def generate_room_name():
    """Generate a short, shareable room ID"""
    return ''.join(random.choices(string.ascii_lowercase + string.digits, k=6))


def room(request, room_name=None):
    """Main whiteboard room view"""
    if not room_name:
        # Generate new room and redirect
        new_room = generate_room_name()
        return redirect('room', room_name=new_room)

    # Get or create room
    room, created = Room.objects.get_or_create(name=room_name)

    return render(request, 'board/room.html', {
        'room_name': room_name,
        'room_id': str(room.id),
        'user_color': generate_user_color(),
        'username': f"User{random.randint(100, 999)}"
    })


def generate_user_color():
    """Generate a random color for user cursor"""
    colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7',
              '#DDA0DD', '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E9',
              '#F8B500', '#00CED1', '#FF69B4', '#32CD32', '#FFD700']
    return random.choice(colors)


@csrf_exempt
@require_http_methods(["GET", "POST"])
def save_board(request, room_name):
    """Save current board state to database"""
    try:
        room, _ = Room.objects.get_or_create(name=room_name)

        if request.method == 'POST':
            data = json.loads(request.body)
            shapes = data.get('shapes', [])

            # Clear existing shapes
            SavedShape.objects.filter(room=room).delete()

            # Save new shapes
            for shape_data in shapes:
                SavedShape.objects.create(
                    room=room,
                    shape_id=shape_data.get('shape_id'),
                    shape_type=shape_data.get('shape_type'),
                    x=shape_data.get('x'),
                    y=shape_data.get('y'),
                    width=shape_data.get('width'),
                    height=shape_data.get('height'),
                    start_x=shape_data.get('start_x'),
                    start_y=shape_data.get('start_y'),
                    end_x=shape_data.get('end_x'),
                    end_y=shape_data.get('end_y'),
                    color=shape_data.get('color'),
                    text=shape_data.get('text'),
                )

            return JsonResponse({'success': True, 'message': 'Board saved!'})

        return JsonResponse({'success': False, 'error': 'Invalid method'})

    except Exception as e:
        return JsonResponse({'success': False, 'error': str(e)}, status=500)


@csrf_exempt
@require_http_methods(["GET"])
def load_board(request, room_name):
    """Load board state from database"""
    try:
        room = Room.objects.get(name=room_name)
        shapes = SavedShape.objects.filter(room=room)

        shapes_data = []
        for shape in shapes:
            shapes_data.append({
                'shape_id': shape.shape_id,
                'shape_type': shape.shape_type,
                'x': shape.x,
                'y': shape.y,
                'width': shape.width,
                'height': shape.height,
                'start_x': shape.start_x,
                'start_y': shape.start_y,
                'end_x': shape.end_x,
                'end_y': shape.end_y,
                'color': shape.color,
                'text': shape.text,
            })

        return JsonResponse({'success': True, 'shapes': shapes_data})

    except Room.DoesNotExist:
        return JsonResponse({'success': True, 'shapes': []})  # Empty board for new rooms
    except Exception as e:
        return JsonResponse({'success': False, 'error': str(e)}, status=500)


@csrf_exempt
@require_http_methods(["POST"])
def create_room(request):
    """Create a new room with a unique ID"""
    room_name = generate_room_name()
    room, _ = Room.objects.get_or_create(name=room_name)

    return JsonResponse({
        'success': True,
        'room_name': room_name,
        'room_url': f'/{room_name}/'
    })
