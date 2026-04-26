from django.urls import path
from . import views

urlpatterns = [
    path("", views.room, kwargs={"room_name": None}, name="home"),
    path("<str:room_name>/", views.room, name="room"),
    path("api/<str:room_name>/save/", views.save_board, name="save_board"),
    path("api/<str:room_name>/load/", views.load_board, name="load_board"),
    path("api/create-room/", views.create_room, name="create_room"),
]
