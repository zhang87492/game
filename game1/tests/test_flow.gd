extends SceneTree

var failures: int = 0
var completed_count: int = 0

func _initialize() -> void:
	call_deferred("run")

func check(condition: bool, description: String) -> void:
	if not condition:
		failures += 1
		push_error(description)

func wait_seconds(seconds: float) -> void:
	await create_timer(seconds).timeout

func click_answer(panel: QuestionPanel, correct: bool) -> void:
	var expected: String = panel._correct_answer()
	for button: Button in panel.buttons:
		if (button.text == expected) == correct and not button.disabled:
			button.pressed.emit()
			return
	check(false, "找不到可点击的选项")

func run() -> void:
	var font: Font = load("res://assets/fonts/NotoSansCJKsc-Regular.otf") as Font
	for character: String in "拼音小餐车üāáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜ":
		check(font.has_char(character.unicode_at(0)), "字体缺失：" + character)
	var valid_pairs: Array[String] = ["ba", "pa", "ma", "fa", "bi", "mi", "bu", "po"]
	for stage: String in ["letters", "blending", "tones"]:
		for data: QuestionData in QuestionBank.all_for(stage):
			check(data != null, "资源未加载")
			check(data.options.size() >= 2 and data.options.size() <= 3, "选项数量错误")
			if stage == "blending":
				check(data.target in valid_pairs, "出现非法拼读")
				check(data.initial + data.final_part == data.target, "声韵组合不匹配")
				check(data.initial in data.options and data.final_part in data.final_options, "拼读答案缺失")
			else:
				check(data.answer in data.options, "答案缺失")
		for repeat: int in range(30):
			var questions: Array[QuestionData] = QuestionBank.make_round(stage)
			check(questions.size() == 6, "不是六题")
			var unique: Dictionary = {}
			for i: int in range(questions.size()):
				unique[questions[i].id] = true
				if i > 0:
					check(questions[i - 1].id != questions[i].id, "相邻题目重复")
			check(unique.size() == mini(6, QuestionBank.all_for(stage).size()), "未优先覆盖不同内容")
	var temp_path: String = "user://automated_test_progress.json"
	var store := ProgressStore.new(temp_path)
	store.clear_progress()
	store.record(QuestionBank.all_for("letters")[0], true)
	var reloaded := ProgressStore.new(temp_path)
	check(reloaded.entries.size() == 1 and reloaded.summary("letters", true) == "a", "记录未正确持久化")
	reloaded.clear_progress()
	check(ProgressStore.new(temp_path).entries.is_empty(), "清空未持久化")
	var broken: FileAccess = FileAccess.open(temp_path, FileAccess.WRITE)
	broken.store_string("invalid json")
	broken.close()
	var damaged := ProgressStore.new(temp_path)
	check(not damaged.error_message.is_empty(), "损坏记录没有提示")
	damaged.record(QuestionBank.all_for("letters")[0], false)
	check(FileAccess.get_file_as_string(temp_path) == "invalid json", "覆盖了未确认清空的损坏记录")
	damaged.clear_progress()
	check(ProgressStore.new(temp_path).error_message.is_empty(), "清空没有恢复存储")
	var app: Control = load("res://scenes/main.tscn").instantiate()
	app.set_meta("automated_test", true)
	root.add_child(app)
	app.store = ProgressStore.new(temp_path)
	for stage: String in ["letters", "blending", "tones"]:
		app.show_parent()
		app._select_stage(stage)
		app.next_button.pressed.emit()
		check(app.page == "intro", "开场未显示")
		app.next_button.pressed.emit()
		check(app.page == "game", "未进入游戏")
		for index: int in range(6):
			var panel: QuestionPanel = app.question_panel
			check(app.question_index == index, "题号错误或跳题")
			if index == 0:
				click_answer(panel, false)
				click_answer(panel, false)
				check(panel.wrong_count == 1, "连点导致重复计错")
				await wait_seconds(0.4)
				click_answer(panel, false)
				await wait_seconds(0.4)
				check(panel.wrong_count == 2 and panel.helped, "第二次答错未进入示范")
				var enabled: int = 0
				for button: Button in panel.buttons:
					if not button.disabled:
						enabled += 1
				check(enabled == 1, "示范后仍可点错误答案")
			click_answer(panel, true)
			panel._on_answer(panel._correct_answer())
			if stage == "blending":
				await wait_seconds(0.4)
				check(panel.blending_step == 1, "未进入韵母步骤")
				click_answer(panel, true)
			if index == 1:
				app.pause_game()
				var before: int = app.question_index
				await wait_seconds(0.3)
				check(app.question_index == before, "暂停后仍推进题目")
				app.resume_game()
			await wait_seconds(1.9)
		check(app.page == "rest", "六题后没有进入休息页")
		check(app.store.rounds == ["letters", "blending", "tones"].find(stage) + 1, "完成轮数错误")
		app.parent_hold.button_down.emit()
		app._process(1.0)
		app.parent_hold.button_up.emit()
		check(app.page == "rest" and app.hold_elapsed == 0, "短按或松手没有取消")
		app.parent_hold.button_down.emit()
		app._process(3.01)
		check(app.page == "parent", "三秒长按未返回家长页")
	app.show_records()
	check(app.page == "records", "记录页不可访问")
	app._confirm_clear()
	await process_frame
	var dialog: ConfirmationDialog = app.get_child(app.get_child_count() - 1) as ConfirmationDialog
	check(dialog != null, "没有清空确认对话框")
	dialog.confirmed.emit()
	check(app.store.entries.is_empty(), "确认清空未生效")
	app.queue_free()
	await process_frame
	if FileAccess.file_exists(temp_path):
		DirAccess.remove_absolute(temp_path)
	print("FLOW TESTS: %s (%d failures)" % ["PASS" if failures == 0 else "FAIL", failures])
	quit(1 if failures else 0)
