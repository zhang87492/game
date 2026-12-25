class_name ToneTrace
extends Control

var tone: int = 1

func _draw() -> void:
	var paths: Array[PackedVector2Array] = [
		PackedVector2Array([Vector2(0.12, 0.3), Vector2(0.88, 0.3)]),
		PackedVector2Array([Vector2(0.12, 0.72), Vector2(0.88, 0.2)]),
		PackedVector2Array([Vector2(0.12, 0.3), Vector2(0.46, 0.78), Vector2(0.88, 0.16)]),
		PackedVector2Array([Vector2(0.12, 0.2), Vector2(0.88, 0.78)]),
	]
	var points: PackedVector2Array = paths[clampi(tone - 1, 0, 3)]
	for index: int in range(points.size()):
		points[index] *= size
	draw_polyline(points, UIStyle.ORANGE, 5, true)
	draw_circle(points[0], 5, UIStyle.ORANGE)
	draw_circle(points[-1], 5, UIStyle.ORANGE)
