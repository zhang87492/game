class_name QuestionBank
extends RefCounted

const IDS: Dictionary = {
	"letters": ["a", "o", "e", "i", "u", "v", "b", "p", "m", "f"],
	"blending": ["ba", "pa", "ma", "fa", "bi", "mi", "bu", "po"],
	"tones": ["ma1", "ma2", "ma3", "ma4"],
}
const TITLES: Dictionary = {"letters": "认字母", "blending": "简单拼读", "tones": "认识四声"}

static func all_for(stage: String) -> Array[QuestionData]:
	var result: Array[QuestionData] = []
	for id: String in IDS[stage]:
		result.append(load("res://data/%s/%s.tres" % [stage, id]) as QuestionData)
	return result

static func make_round(stage: String) -> Array[QuestionData]:
	var pool: Array[QuestionData] = all_for(stage)
	pool.shuffle()
	var result: Array[QuestionData] = []
	while result.size() < 6:
		for item: QuestionData in pool:
			if result.size() == 6:
				break
			# 四声题第二轮不与上一题重复。
			if not result.is_empty() and result.back().id == item.id:
				continue
			result.append(item)
	return result
