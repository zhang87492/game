class_name StoryView
extends Control

const BACKGROUNDS: Array[String] = ["kitchen", "bridge", "home"]
var background: Texture2D
var rabbit: Texture2D = preload("res://assets/art/rabbit.svg")
var bear: Texture2D = preload("res://assets/art/bear.svg")
var cart: Texture2D = preload("res://assets/art/cart.svg")
var food: Texture2D = preload("res://assets/art/food.svg")
var phase: int = 0
var rabbit_x: float = 0.18
var bridge_progress: float = 0.0
var food_flight: float = -1.0
var celebration: float = 0.0
var guide_visible: bool = false
var guide_time: float = 0.0
var anim: Tween

func _ready() -> void:
	set_phase(0)

func _process(delta: float) -> void:
	if guide_visible:
		guide_time += delta
		queue_redraw()

func set_phase(value: int) -> void:
	phase = value
	background = load("res://assets/art/%s.svg" % BACKGROUNDS[phase]) as Texture2D
	rabbit_x = 0.18
	bridge_progress = 0.0
	food_flight = -1.0
	celebration = 0.0
	queue_redraw()

func _draw() -> void:
	if background == null:
		return
	# 以高度等比绘制，宽屏两侧延展底色，避免把窗户和树木横向拉扁。
	draw_rect(Rect2(Vector2.ZERO, size), Color("f1e7d1") if phase == 0 else Color("eaf0dc"))
	draw_rect(Rect2(0, size.y * 0.803, size.x, size.y * 0.197), Color("d8c29b") if phase == 0 else Color("c8d5ae"))
	var backdrop_size := Vector2(1000, 340) * (size.y / 340.0)
	var edge_width: float = (size.x - backdrop_size.x) * 0.5
	if edge_width > 0:
		draw_texture_rect_region(background, Rect2(0, 0, edge_width, size.y), Rect2(0, 0, 1, 340))
		draw_texture_rect_region(background, Rect2(size.x - edge_width, 0, edge_width, size.y), Rect2(999, 0, 1, 340))
	draw_texture_rect(background, Rect2(Vector2(edge_width, 0), backdrop_size), false)
	var factor: float = minf(size.y / 340.0, 1.15)
	var floor_y: float = size.y * 0.91
	if phase == 1:
		for index: int in range(8):
			if float(index) / 8.0 < bridge_progress:
				var plank := Rect2(size.x * (0.40 + index * 0.027), floor_y - 14, size.x * 0.03, 13)
				draw_style_box(UIStyle.box(Color("b78859"), 3), plank)
	var bunny_size := Vector2(134, 218) * factor
	draw_texture_rect(rabbit, Rect2(Vector2(size.x * rabbit_x, floor_y - bunny_size.y), bunny_size), false)
	var cart_size := Vector2(160, 120) * factor
	draw_texture_rect(cart, Rect2(Vector2(size.x * rabbit_x + bunny_size.x * 0.68, floor_y - cart_size.y + 5), cart_size), false)
	if phase == 2:
		var bear_size := Vector2(170, 210) * factor
		draw_texture_rect(bear, Rect2(Vector2(size.x * 0.75, floor_y - bear_size.y), bear_size), false)
	if food_flight >= 0.0:
		var start := Vector2(size.x * 0.65, size.y * 0.36)
		var finish := Vector2(size.x * rabbit_x + bunny_size.x, floor_y - cart_size.y)
		var position: Vector2 = start.lerp(finish, food_flight) - Vector2(0, sin(food_flight * PI) * 75)
		draw_texture_rect(food, Rect2(position, Vector2(74, 74) * factor), false)
	if celebration > 0.0:
		for index: int in range(18):
			var x: float = size.x * (0.1 + float(index) / 21.0)
			var y: float = size.y * 0.2 + sin(index * 2.4) * 40 + celebration * 65
			var tint: Color = [Color("df9a65"), Color("e0c567"), Color("88a377")][index % 3]
			draw_circle(Vector2(x, y), 5 + index % 4, tint)
	if guide_visible:
		var location := Vector2(size.x * 0.53, size.y * 0.58 + sin(guide_time * 4.0) * 8)
		var radius: float = 18 + fmod(guide_time, 1.0) * 18
		draw_arc(location, radius, 0, TAU, 40, Color(1, 1, 1, 0.7), 3, true)
		draw_texture_rect(preload("res://assets/art/hand.svg"), Rect2(location, Vector2(50, 64)), false)

func animate_success(question_index: int) -> void:
	if anim != null:
		anim.kill()
	anim = create_tween()
	if phase == 0:
		food_flight = 0.0
		anim.tween_method(_set_food, 0.0, 1.0, 0.65).set_trans(Tween.TRANS_QUAD)
	elif phase == 1:
		anim.tween_method(_set_bridge, bridge_progress, 0.5 if question_index % 2 == 0 else 1.0, 0.5)
		if question_index % 2 == 1:
			anim.tween_method(_set_rabbit, rabbit_x, 0.66, 0.7)
	else:
		anim.tween_method(_set_rabbit, rabbit_x, 0.44, 0.55)
		anim.tween_method(_set_celebration, 0.1, 1.0, 0.5)
	await anim.finished

func _set_food(value: float) -> void:
	food_flight = value
	queue_redraw()

func _set_bridge(value: float) -> void:
	bridge_progress = value
	queue_redraw()

func _set_rabbit(value: float) -> void:
	rabbit_x = value
	queue_redraw()

func _set_celebration(value: float) -> void:
	celebration = value
	queue_redraw()
