extends Control

const QUESTION_SCENE: PackedScene = preload("res://scenes/question_panel.tscn")
const STORY_SCENE: PackedScene = preload("res://scenes/story_view.tscn")
const STAGES: Array[String] = ["letters", "blending", "tones"]
const CHAPTERS: Array[String] = ["01  森林小厨房", "02  小河上的桥", "03  小熊的家"]

var store: ProgressStore
var selected_stage: String = "letters"
var page: String = "parent"
var round_questions: Array[QuestionData] = []
var question_index: int = 0
var transitioning: bool = false
var round_finished: bool = false
var body: VBoxContainer
var story: StoryView
var question_panel: QuestionPanel
var chapter_label: Label
var progress_label: Label
var stage_buttons: Array[Button] = []
var next_button: Button
var parent_hold: Button
var hold_bar: ProgressBar
var holding: bool = false
var hold_elapsed: float = 0.0
var pause_overlay: Control
var content_root: MarginContainer

func _ready() -> void:
	theme = UIStyle.theme()
	store = ProgressStore.new()
	var background := ColorRect.new()
	background.color = UIStyle.CREAM
	background.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	background.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(background)
	content_root = MarginContainer.new()
	content_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	for side: String in ["left", "right"]:
		content_root.add_theme_constant_override("margin_" + side, 40)
	for side: String in ["top", "bottom"]:
		content_root.add_theme_constant_override("margin_" + side, 22)
	add_child(content_root)
	var shell := VBoxContainer.new()
	shell.add_theme_constant_override("separation", 16)
	content_root.add_child(shell)
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 12)
	shell.add_child(header)
	var logo := TextureRect.new()
	logo.texture = preload("res://assets/art/icon.svg")
	logo.custom_minimum_size = Vector2(52, 52)
	logo.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	header.add_child(logo)
	var brand := VBoxContainer.new()
	brand.add_theme_constant_override("separation", 0)
	brand.add_child(UIStyle.label("拼音小餐车", 25))
	brand.add_child(UIStyle.label("FOREST DELIVERY CLUB", 11, UIStyle.MUTED))
	header.add_child(brand)
	header.add_child(UIStyle.spacer())
	header.add_child(UIStyle.label("离线演示  /  语音待补", 17, UIStyle.MUTED))
	var audio: Button = UIStyle.button("语音待补", Vector2(124, 48))
	audio.disabled = true
	header.add_child(audio)
	body = VBoxContainer.new()
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 14)
	shell.add_child(body)
	show_parent()

func _clear_body() -> void:
	for child: Node in body.get_children():
		body.remove_child(child)
		child.queue_free()
	story = null
	question_panel = null
	next_button = null
	parent_hold = null
	hold_bar = null
	stage_buttons.clear()
	holding = false
	hold_elapsed = 0.0

func show_parent() -> void:
	page = "parent"
	_clear_body()
	var title_row := HBoxContainer.new()
	var titles := VBoxContainer.new()
	titles.add_child(UIStyle.label("今天，给小熊送一份快乐", 34))
	titles.add_child(UIStyle.label("家长准备好，小兔就可以出发了。", 18, UIStyle.MUTED))
	title_row.add_child(titles)
	title_row.add_child(UIStyle.spacer())
	var records: Button = UIStyle.button("演示记录", Vector2(132, 54))
	records.pressed.connect(show_records)
	title_row.add_child(records)
	body.add_child(title_row)
	var row := HBoxContainer.new()
	row.size_flags_vertical = Control.SIZE_EXPAND_FILL
	row.add_theme_constant_override("separation", 28)
	body.add_child(row)
	var left := VBoxContainer.new()
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left.add_theme_constant_override("separation", 12)
	row.add_child(left)
	story = STORY_SCENE.instantiate() as StoryView
	story.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left.add_child(story)
	left.add_child(UIStyle.label("厨房装好餐点  ·  过桥看风景  ·  敲敲小熊的门", 17, UIStyle.MUTED))
	var right := VBoxContainer.new()
	right.custom_minimum_size.x = 380
	right.add_theme_constant_override("separation", 10)
	row.add_child(right)
	right.add_child(UIStyle.label("选择今天的体验", 22))
	var descriptions: Array[String] = ["a o e …  找到一样的字母", "b + a → ba  让字母做朋友", "mā má mǎ mà  看看四条小路"]
	for index: int in range(3):
		var stage: String = STAGES[index]
		var button: Button = UIStyle.button("%02d   %s\n%s" % [index + 1, QuestionBank.TITLES[stage], descriptions[index]], Vector2(380, 84))
		button.alignment = HORIZONTAL_ALIGNMENT_LEFT
		button.add_theme_font_size_override("font_size", 19)
		button.pressed.connect(_select_stage.bind(stage))
		right.add_child(button)
		stage_buttons.append(button)
	var stretch := Control.new()
	stretch.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right.add_child(stretch)
	next_button = UIStyle.button("准备好了，去送餐  →", Vector2(380, 62))
	UIStyle.primary(next_button)
	next_button.pressed.connect(show_intro)
	right.add_child(next_button)
	_select_stage(selected_stage)
	body.add_child(UIStyle.label("每轮 6 个小挑战  ·  完成后休息  ·  本原型没有教学语音，需家长陪同体验", 16, UIStyle.MUTED))

func _select_stage(stage: String) -> void:
	selected_stage = stage
	for index: int in range(stage_buttons.size()):
		var chosen: bool = STAGES[index] == stage
		stage_buttons[index].add_theme_stylebox_override("normal", UIStyle.box(UIStyle.PALE if chosen else Color.WHITE, 20, UIStyle.GREEN if chosen else Color("e2e6d5"), 2))

func show_intro() -> void:
	if page != "parent":
		return
	page = "intro"
	_clear_body()
	body.add_child(UIStyle.label("小兔的第一份送餐任务", 34))
	body.add_child(UIStyle.label("看看目标，点一下餐篮。我们一起把午餐送到小熊家。", 21, UIStyle.MUTED))
	story = STORY_SCENE.instantiate() as StoryView
	story.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(story)
	story.guide_visible = true
	var row := HBoxContainer.new()
	row.add_child(UIStyle.label("本轮：%s  ·  6 个挑战\n演示模式用可见目标代替听音。", 20))
	row.add_child(UIStyle.spacer())
	next_button = UIStyle.button("和小兔一起出发  →", Vector2(320, 74))
	UIStyle.primary(next_button)
	next_button.pressed.connect(start_round)
	row.add_child(next_button)
	body.add_child(row)

func start_round() -> void:
	if page != "intro":
		return
	page = "game"
	round_questions = QuestionBank.make_round(selected_stage)
	question_index = 0
	transitioning = false
	round_finished = false
	_clear_body()
	var row := HBoxContainer.new()
	chapter_label = UIStyle.label(CHAPTERS[0], 28)
	row.add_child(chapter_label)
	row.add_child(UIStyle.spacer())
	progress_label = UIStyle.label("", 20, UIStyle.MUTED)
	row.add_child(progress_label)
	var pause_button: Button = UIStyle.button("暂停", Vector2(88, 48))
	pause_button.pressed.connect(pause_game)
	row.add_child(pause_button)
	body.add_child(row)
	story = STORY_SCENE.instantiate() as StoryView
	story.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(story)
	question_panel = QUESTION_SCENE.instantiate() as QuestionPanel
	question_panel.completed.connect(_on_question_completed)
	body.add_child(question_panel)
	_show_current_question()

func _show_current_question() -> void:
	var phase: int = question_index / 2
	if question_index % 2 == 0:
		story.set_phase(phase)
	chapter_label.text = CHAPTERS[phase]
	progress_label.text = "%s   ·   %d / 6" % [QuestionBank.TITLES[selected_stage], question_index + 1]
	question_panel.show_question(round_questions[question_index], question_index == 0)

func _on_question_completed(question: QuestionData, helped: bool) -> void:
	if transitioning or page != "game" or round_finished:
		return
	transitioning = true
	store.record(question, helped)
	await story.animate_success(question_index)
	question_index += 1
	if question_index == 6:
		round_finished = true
		store.finish_round()
		show_rest()
	else:
		_show_current_question()
	transitioning = false

func show_rest() -> void:
	page = "rest"
	_clear_body()
	var title := UIStyle.label("叮咚！小熊的午餐送到啦", 38)
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	body.add_child(title)
	var subtitle := UIStyle.label("谢谢你，小小送餐员。现在让眼睛休息一下吧。", 21, UIStyle.MUTED)
	subtitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	body.add_child(subtitle)
	story = STORY_SCENE.instantiate() as StoryView
	story.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(story)
	story.set_phase(2)
	story.rabbit_x = 0.43
	story.celebration = 1.0
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 18)
	var sticker := TextureRect.new()
	sticker.texture = preload("res://assets/art/sticker.svg")
	sticker.custom_minimum_size = Vector2(88, 88)
	sticker.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	row.add_child(sticker)
	row.add_child(UIStyle.label("收下一枚「暖心送餐员」贴纸\n六个小挑战都完成啦！", 22))
	row.add_child(UIStyle.spacer())
	var parent := VBoxContainer.new()
	parent_hold = UIStyle.button("家长入口 · 长按 3 秒", Vector2(290, 62))
	parent_hold.button_down.connect(func() -> void: holding = true)
	parent_hold.button_up.connect(_cancel_hold)
	parent_hold.mouse_exited.connect(_cancel_hold)
	parent.add_child(parent_hold)
	hold_bar = ProgressBar.new()
	hold_bar.max_value = 3.0
	hold_bar.show_percentage = false
	hold_bar.custom_minimum_size.y = 6
	hold_bar.add_theme_stylebox_override("background", UIStyle.box(Color("e5e8d9"), 3))
	hold_bar.add_theme_stylebox_override("fill", UIStyle.box(UIStyle.GREEN, 3))
	parent.add_child(hold_bar)
	row.add_child(parent)
	body.add_child(row)
	body.add_child(UIStyle.label("演示体验已结束，下一轮由家长开启。", 16, UIStyle.MUTED))

func _process(delta: float) -> void:
	if page == "rest" and holding:
		hold_elapsed += delta
		hold_bar.value = hold_elapsed
		if hold_elapsed >= 3.0:
			holding = false
			show_parent()

func _cancel_hold() -> void:
	holding = false
	hold_elapsed = 0.0
	if is_instance_valid(hold_bar):
		hold_bar.value = 0.0

func show_records() -> void:
	page = "records"
	_clear_body()
	body.add_child(UIStyle.label("留下一点小小的足迹", 34))
	body.add_child(UIStyle.label("这里仅记录原型的演示操作，不代表孩子的学习成绩。", 19, UIStyle.MUTED))
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_child(scroll)
	var column := VBoxContainer.new()
	column.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	column.add_theme_constant_override("separation", 14)
	scroll.add_child(column)
	for stage: String in STAGES:
		var panel := PanelContainer.new()
		panel.add_theme_stylebox_override("panel", UIStyle.box(Color.WHITE, 22))
		var lines := VBoxContainer.new()
		lines.add_child(UIStyle.label(QuestionBank.TITLES[stage], 24))
		for text: String in ["已体验：" + store.summary(stage), "需要提示：" + store.summary(stage, true)]:
			var label: Label = UIStyle.label(text, 20, UIStyle.MUTED)
			label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			lines.add_child(label)
		panel.add_child(lines)
		column.add_child(panel)
	if not store.error_message.is_empty():
		column.add_child(UIStyle.label(store.error_message, 18, UIStyle.ORANGE))
	var row := HBoxContainer.new()
	var clear_button: Button = UIStyle.button("清空演示记录", Vector2(190, 58))
	clear_button.pressed.connect(_confirm_clear)
	row.add_child(clear_button)
	row.add_child(UIStyle.spacer())
	var back: Button = UIStyle.button("返回准备页", Vector2(220, 58))
	UIStyle.primary(back)
	back.pressed.connect(show_parent)
	row.add_child(back)
	body.add_child(row)

func _confirm_clear() -> void:
	var dialog := ConfirmationDialog.new()
	dialog.title = "清空演示记录"
	dialog.dialog_text = "清空本机的已体验内容和提示记录？"
	dialog.ok_button_text = "清空"
	dialog.cancel_button_text = "保留"
	dialog.confirmed.connect(func() -> void:
		store.clear_progress()
		show_records()
		dialog.queue_free())
	dialog.canceled.connect(dialog.queue_free)
	add_child(dialog)
	dialog.popup_centered(Vector2i(480, 180))

func pause_game() -> void:
	if page != "game" or is_instance_valid(pause_overlay):
		return
	_cancel_hold()
	pause_overlay = ColorRect.new()
	(pause_overlay as ColorRect).color = Color(0.12, 0.2, 0.15, 0.65)
	pause_overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	pause_overlay.process_mode = Node.PROCESS_MODE_ALWAYS
	pause_overlay.z_index = 10
	add_child(pause_overlay)
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	pause_overlay.add_child(center)
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", UIStyle.box(UIStyle.CREAM, 28))
	center.add_child(panel)
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 18)
	column.add_child(UIStyle.label("小餐车休息一下", 32))
	column.add_child(UIStyle.label("回来后，点一下继续送餐。", 20, UIStyle.MUTED))
	var resume_button: Button = UIStyle.button("继续送餐", Vector2(340, 64))
	UIStyle.primary(resume_button)
	resume_button.pressed.connect(resume_game)
	column.add_child(resume_button)
	panel.add_child(column)
	get_tree().paused = true

func resume_game() -> void:
	get_tree().paused = false
	if is_instance_valid(pause_overlay):
		pause_overlay.queue_free()
		pause_overlay = null

func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_PAUSED or what == NOTIFICATION_WM_WINDOW_FOCUS_OUT:
		_cancel_hold()
		if is_inside_tree() and not get_meta("automated_test", false):
			pause_game()
	if what == NOTIFICATION_WM_GO_BACK_REQUEST and is_inside_tree():
		pause_game()
