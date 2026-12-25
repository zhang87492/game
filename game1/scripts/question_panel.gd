class_name QuestionPanel
extends PanelContainer

signal completed(question: QuestionData, helped: bool)
signal answer_attempted(correct: bool, helped: bool)

var question: QuestionData
var options_row: HBoxContainer
var prompt: Label
var hint: Label
var result_label: Label
var guide: TextureRect
var buttons: Array[Button] = []
var wrong_count: int = 0
var helped: bool = false
var blending_step: int = 0
var locked: bool = false
var revision: int = 0
var hint_tween: Tween
var target_trace: ToneTrace

func _ready() -> void:
	add_theme_stylebox_override("panel", UIStyle.box(Color.WHITE, 28))
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 5)
	add_child(column)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 28)
	column.add_child(row)
	var instructions := VBoxContainer.new()
	instructions.custom_minimum_size.x = 350
	row.add_child(instructions)
	prompt = UIStyle.label("", 18, UIStyle.MUTED)
	instructions.add_child(prompt)
	result_label = UIStyle.label("", 48)
	instructions.add_child(result_label)
	target_trace = ToneTrace.new()
	target_trace.position = Vector2(160, 18)
	target_trace.size = Vector2(130, 42)
	target_trace.mouse_filter = Control.MOUSE_FILTER_IGNORE
	result_label.add_child(target_trace)
	target_trace.hide()
	options_row = HBoxContainer.new()
	options_row.add_theme_constant_override("separation", 16)
	options_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(options_row)
	hint = UIStyle.label("", 17, UIStyle.MUTED)
	column.add_child(hint)
	guide = TextureRect.new()
	guide.texture = preload("res://assets/art/hand.svg")
	guide.size = Vector2(44, 56)
	guide.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	guide.mouse_filter = Control.MOUSE_FILTER_IGNORE
	guide.z_index = 4
	result_label.add_child(guide)
	guide.hide()

func show_question(data: QuestionData, first_question: bool = false) -> void:
	revision += 1
	question = data
	wrong_count = 0
	helped = false
	blending_step = 0
	locked = false
	result_label.text = question.target
	target_trace.visible = question.stage == "tones"
	target_trace.tone = question.tone
	target_trace.queue_redraw()
	prompt.text = "看看目标，把一样的放进餐篮"
	if question.stage == "blending":
		prompt.text = "先选声母，再选韵母"
		result_label.text = "%s + %s → %s" % [question.initial, question.final_part, question.target]
	elif question.stage == "tones":
		prompt.text = "看看声调，找到一样的小餐篮"
	_build_options()
	hint.text = "演示模式：看目标点选 · 语音待补"
	if first_question:
		_show_hand()

func _correct_answer() -> String:
	if question.stage == "blending":
		return question.initial if blending_step == 0 else question.final_part
	return question.answer

func _build_options() -> void:
	_hide_hand()
	for child: Node in options_row.get_children():
		options_row.remove_child(child)
		child.queue_free()
	buttons.clear()
	var values: Array[String] = []
	var source: PackedStringArray = question.final_options if question.stage == "blending" and blending_step == 1 else question.options
	for value: String in source:
		values.append(value)
	values.shuffle()
	for value: String in values:
		var button: Button = UIStyle.button(value, Vector2(140, 120))
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		button.add_theme_font_size_override("font_size", 46)
		button.pressed.connect(_on_answer.bind(value))
		options_row.add_child(button)
		buttons.append(button)
		if question.stage == "tones":
			var trace := ToneTrace.new()
			trace.tone = ["mā", "má", "mǎ", "mà"].find(value) + 1
			trace.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
			trace.offset_left = 30
			trace.offset_right = -30
			trace.offset_top = 8
			trace.offset_bottom = 30
			trace.mouse_filter = Control.MOUSE_FILTER_IGNORE
			button.add_child(trace)

func _on_answer(value: String) -> void:
	if locked:
		return
	locked = true
	_hide_hand()
	var ticket: int = revision
	var correct: bool = value == _correct_answer()
	if not correct:
		wrong_count += 1
		helped = true
		answer_attempted.emit(false, true)
		if wrong_count >= 2:
			hint.text = "看，亮起来的是答案。你来点一下吧！"
			for button: Button in buttons:
				if button.text == _correct_answer():
					button.add_theme_stylebox_override("normal", UIStyle.box(Color("eaf1d8"), 20, UIStyle.GREEN, 4))
				else:
					button.disabled = true
			_show_hand()
		else:
			hint.text = "再看看左边的目标，我们一起试一试。"
		var tween: Tween = create_tween()
		tween.tween_property(result_label, "modulate", Color("dc8958"), 0.15)
		tween.tween_property(result_label, "modulate", Color.WHITE, 0.2)
		await tween.finished
		if ticket == revision:
			locked = false
		return
	answer_attempted.emit(true, helped)
	for button: Button in buttons:
		button.disabled = true
	if question.stage == "blending" and blending_step == 0:
		blending_step = 1
		wrong_count = 0
		hint.text = "声母放好啦！现在选韵母。"
		await get_tree().create_timer(0.3, false).timeout
		if ticket != revision:
			return
		_build_options()
		locked = false
		return
	hint.text = "选好啦！小餐车出发。"
	if question.stage == "blending":
		result_label.text = ""
		var initial_label: Label = UIStyle.label(question.initial, 48)
		var final_label: Label = UIStyle.label(question.final_part, 48)
		initial_label.position = Vector2.ZERO
		final_label.position = Vector2(140, 0)
		result_label.add_child(initial_label)
		result_label.add_child(final_label)
		var tween: Tween = create_tween()
		tween.tween_property(final_label, "position:x", 27.0, 0.4).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN_OUT)
		tween.tween_callback(func() -> void:
			initial_label.queue_free()
			final_label.queue_free()
			result_label.text = question.target)
		tween.tween_interval(0.1)
		await tween.finished
	if ticket == revision:
		completed.emit(question, helped)

func _show_hand() -> void:
	var ticket: int = revision
	await get_tree().process_frame
	if not is_inside_tree() or ticket != revision:
		return
	for button: Button in buttons:
		if button.text == _correct_answer():
			guide.position = button.global_position - result_label.global_position + Vector2(button.size.x * 0.65, 76)
			guide.show()
			hint_tween = create_tween().set_loops(3)
			hint_tween.tween_property(guide, "position:y", guide.position.y - 9, 0.4)
			hint_tween.tween_property(guide, "position:y", guide.position.y, 0.4)

func _hide_hand() -> void:
	if hint_tween != null:
		hint_tween.kill()
	if guide != null:
		guide.hide()
