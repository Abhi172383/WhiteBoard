import uuid
from django.db import models


class Room(models.Model):
    """Room for collaborative whiteboard session"""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=50, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_activity = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name

    class Meta:
        ordering = ['-last_activity']


class SavedShape(models.Model):
    """Persisted shape in a room"""
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name='shapes')
    shape_id = models.CharField(max_length=100)  # Original client-generated ID
    shape_type = models.CharField(max_length=20)  # rectangle, circle, line, text
    x = models.FloatField(null=True, blank=True)
    y = models.FloatField(null=True, blank=True)
    width = models.FloatField(null=True, blank=True)
    height = models.FloatField(null=True, blank=True)
    start_x = models.FloatField(null=True, blank=True)
    start_y = models.FloatField(null=True, blank=True)
    end_x = models.FloatField(null=True, blank=True)
    end_y = models.FloatField(null=True, blank=True)
    color = models.CharField(max_length=20, default='#000000')
    text = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.shape_type} in {self.room.name}"

    class Meta:
        ordering = ['created_at']
