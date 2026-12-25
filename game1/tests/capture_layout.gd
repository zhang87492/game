extends SceneTree

var app: Control
var failures: int = 0

func _initialize() -> void:
	call_deferred("run")

func snapshot(name: String) -> void:
	await create_timer(0.15).timeout
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png("res://test-output/" + name + ".png")
	if is_instance_valid(app.question_panel):
		for button: Button in app.question_panel.buttons:
			if not Rect2(Vector2.ZERO, Vector2(root.size)).encloses(button.get_global_rect()):
				failures += 1
				push_error("选项超出画面：" + name)

func run() -> void:
	DirAccess.make_dir_recursive_absolute("res://test-output")
	root.size = Vector2i(1280, 720)
	app = load("res://scenes/main.tscn").instantiate()
	app.set_meta("automated_test", true)
	root.add_child(app)
	app.store = ProgressStore.new("user://capture_progress.json")
	app.store.clear_progress()
	await snapshot("01-parent")
	await click(app.next_button)
	if app.page != "intro":
		failures += 1
		push_error("鼠标输入没有进入开场")
		quit(1)
		return
	await snapshot("02-intro")
	await click(app.next_button)
	if app.page != "game":
		failures += 1
		push_error("鼠标输入没有开始送餐")
		quit(1)
		return
	app.question_panel.show_question(QuestionBank.all_for("letters")[5])
	await snapshot("03-letters")
	for button: Button in app.question_panel.buttons:
		if button.text == app.question_panel._correct_answer():
			await click(button)
			break
	await create_timer(0.9).timeout
	if app.question_index != 1:
		failures += 1
		push_error("真实鼠标答题没有推进流程")
	app.question_index = 2
	app.story.set_phase(1)
	app.story.bridge_progress = 0.5
	app.chapter_label.text = app.CHAPTERS[1]
	app.progress_label.text = "简单拼读   ·   3 / 6"
	app.question_panel.show_question(QuestionBank.all_for("blending")[0])
	await snapshot("04-blending")
	app.question_panel.show_question(QuestionBank.all_for("tones")[2])
	app.progress_label.text = "认识四声   ·   3 / 6"
	await snapshot("05-tones")
	app.show_rest()
	await snapshot("06-rest")
	app.show_records()
	await snapshot("07-records")
	root.size = Vector2i(1600, 720)
	app.show_parent()
	await snapshot("08-parent-wide")
	app.show_intro()
	app.start_round()
	await snapshot("09-game-wide")
	app.pause_game()
	await snapshot("10-paused")
	app.resume_game()
	if FileAccess.file_exists("user://capture_progress.json"):
		DirAccess.remove_absolute("user://capture_progress.json")
	print("LAYOUT CAPTURE: %s" % ["PASS" if failures == 0 else "FAIL"])
	quit(failures)

func click(button: Button) -> void:
	var position: Vector2 = button.get_global_rect().get_center()
	var motion := InputEventMouseMotion.new()
	motion.position = position
	root.push_input(motion, true)
	var press := InputEventMouseButton.new()
	press.button_index = MOUSE_BUTTON_LEFT
	press.position = position
	press.pressed = true
	root.push_input(press, true)
	await process_frame
	var release := InputEventMouseButton.new()
	release.button_index = MOUSE_BUTTON_LEFT
	release.position = position
	release.pressed = false
	root.push_input(release, true)
	await process_frame
