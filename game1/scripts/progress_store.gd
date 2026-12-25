class_name ProgressStore
extends RefCounted

const SAVE_PATH: String = "user://demo_progress.json"
var entries: Dictionary = {}
var rounds: int = 0
var error_message: String = ""
var path: String

func _init(save_path: String = SAVE_PATH) -> void:
	path = save_path
	read_progress()

func read_progress() -> void:
	if not FileAccess.file_exists(path):
		return
	var file: FileAccess = FileAccess.open(path, FileAccess.READ)
	if file == null:
		error_message = "演示记录暂时无法读取。"
		return
	var parser := JSON.new()
	if parser.parse(file.get_as_text()) != OK:
		error_message = "演示记录损坏，请在家长页清空后重新体验。"
		return
	var value: Variant = parser.data
	if not value is Dictionary or not value.get("entries") is Dictionary or not value.get("rounds") is float:
		error_message = "演示记录损坏，请在家长页清空后重新体验。"
		return
	for key: Variant in value.entries:
		var entry: Variant = value.entries[key]
		if not entry is Dictionary or not entry.get("target") is String or not entry.get("stage") is String or not entry.get("helped") is bool:
			error_message = "演示记录损坏，请在家长页清空后重新体验。"
			return
	entries = value.entries
	rounds = int(value.rounds)

func record(question: QuestionData, helped: bool) -> void:
	var previous: Dictionary = entries.get(question.id, {})
	entries[question.id] = {
		"target": question.target, "stage": question.stage,
		"helped": helped or bool(previous.get("helped", false)),
	}
	save_progress()

func finish_round() -> void:
	rounds += 1
	save_progress()

func clear_progress() -> void:
	entries.clear()
	rounds = 0
	error_message = ""
	save_progress()

func save_progress() -> void:
	# 保留损坏文件，直到用户明确清空，避免用不完整内容覆盖。
	if not error_message.is_empty():
		return
	var file: FileAccess = FileAccess.open(path + ".tmp", FileAccess.WRITE)
	if file == null:
		error_message = "演示记录无法保存，请检查可用空间。"
		return
	file.store_string(JSON.stringify({"entries": entries, "rounds": rounds}))
	file.close()
	var result: Error = DirAccess.rename_absolute(path + ".tmp", path)
	if result != OK:
		error_message = "演示记录无法保存，请检查可用空间。"

func summary(stage: String, helped_only: bool = false) -> String:
	var words: PackedStringArray = []
	for entry: Dictionary in entries.values():
		if entry.stage == stage and (not helped_only or entry.helped):
			words.append(entry.target)
	return "、".join(words) if not words.is_empty() else "暂无"
