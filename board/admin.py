from django.contrib import admin
from .models import Room, SavedShape

@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ('name', 'created_at', 'last_activity')
    search_fields = ('name',)
    list_filter = ('created_at',)

@admin.register(SavedShape)
class SavedShapeAdmin(admin.ModelAdmin):
    list_display = ('shape_id', 'shape_type', 'room', 'color', 'created_at')
    search_fields = ('shape_id', 'room__name')
    list_filter = ('shape_type', 'created_at')
