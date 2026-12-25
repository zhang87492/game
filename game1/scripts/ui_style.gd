class_name UIStyle
extends RefCounted

const INK: Color = Color("354c40")
const MUTED: Color = Color("758176")
const GREEN: Color = Color("66865c")
const PALE: Color = Color("eef1df")
const CREAM: Color = Color("fbf7ed")
const ORANGE: Color = Color("dc8958")

static func box(color: Color, radius: int = 24, border: Color = Color.TRANSPARENT, width: int = 0) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.set_corner_radius_all(radius)
	style.border_color = border
	style.set_border_width_all(width)
	style.content_margin_left = 22
	style.content_margin_right = 22
	style.content_margin_top = 14
	style.content_margin_bottom = 14
	return style

static func theme() -> Theme:
	var result := Theme.new()
	result.default_font = load("res://assets/fonts/NotoSansCJKsc-Regular.otf") as Font
	result.default_font_size = 20
	result.set_color("font_color", "Label", INK)
	result.set_color("font_color", "Button", INK)
	result.set_color("font_hover_color", "Button", INK)
	result.set_color("font_pressed_color", "Button", INK)
	result.set_color("font_disabled_color", "Button", MUTED)
	result.set_stylebox("normal", "Button", box(Color.WHITE, 20, Color("e2e6d5"), 2))
	result.set_stylebox("hover", "Button", box(PALE, 20, GREEN, 2))
	result.set_stylebox("pressed", "Button", box(Color("dbe6cc"), 20, GREEN, 3))
	result.set_stylebox("disabled", "Button", box(Color("f0eee6"), 20))
	result.set_stylebox("focus", "Button", box(Color.TRANSPARENT, 20, ORANGE, 3))
	return result

static func label(text: String, font_size: int = 22, color: Color = INK) -> Label:
	var result := Label.new()
	result.text = text
	result.add_theme_font_size_override("font_size", font_size)
	result.add_theme_color_override("font_color", color)
	return result

static func button(text: String, min_size: Vector2 = Vector2(0, 58)) -> Button:
	var result := Button.new()
	result.text = text
	result.custom_minimum_size = min_size
	result.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	return result

static func primary(button: Button) -> void:
	button.add_theme_stylebox_override("normal", box(GREEN, 22))
	button.add_theme_stylebox_override("hover", box(Color("78966c"), 22))
	button.add_theme_stylebox_override("pressed", box(Color("506f47"), 22))
	for state: String in ["font_color", "font_hover_color", "font_pressed_color"]:
		button.add_theme_color_override(state, Color.WHITE)

static func margin(child: Control, amount: int = 24) -> MarginContainer:
	var wrapper := MarginContainer.new()
	for side: String in ["left", "top", "right", "bottom"]:
		wrapper.add_theme_constant_override("margin_" + side, amount)
	wrapper.add_child(child)
	return wrapper

static func spacer() -> Control:
	var result := Control.new()
	result.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return result
