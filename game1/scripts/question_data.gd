class_name QuestionData
extends Resource

@export var id: String = ""
@export_enum("letters", "blending", "tones") var stage: String = "letters"
@export var target: String = ""
@export var options: PackedStringArray = []
@export var answer: String = ""
@export var initial: String = ""
@export var final_part: String = ""
@export var final_options: PackedStringArray = []
@export_range(0, 4) var tone: int = 0
