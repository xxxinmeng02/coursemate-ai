"""Messages in the language the student chose. The Chinese text in the code is the key."""
from contextvars import ContextVar
from typing import Literal

Language = Literal["zh", "en"]
_language: ContextVar[Language] = ContextVar("language", default="zh")


def use_language(accept_language: str | None) -> None:
    """Answer the rest of this request in the first language of an Accept-Language header."""
    tag = (accept_language or "*").strip().lower()
    _language.set("zh" if tag.startswith(("zh", "*")) else "en")


def current_language() -> Language:
    return _language.get()


def t(text: str, /, **values) -> str:
    """Text without a translation stays Chinese; tests/test_i18n.py lists such text."""
    if _language.get() == "en":
        text = EN.get(text, text)
    return text.format(**values) if values else text


def every_language(text: str, /, **values) -> list[str]:
    """All forms a saved text can have, since students can switch language later."""
    return [text.format(**values), EN[text].format(**values)]


EN: dict[str, str] = {
    # Accounts
    "请先登录": "Sign in first",
    "邮箱格式不正确": "This is not a valid email address",
    "密码至少要 {n} 个字符": "The password needs at least {n} characters",
    "这个邮箱已经注册过，请直接登录": "This email already has an account. Sign in instead",
    "邮箱或密码不正确": "The email or password is wrong",
    "尝试次数太多，请过一会儿再试": "Too many attempts. Please try again later",
    "只有网站的管理者可以打开评测后台": "Only the site owner can open the evaluation pages",
    "地址中的编号不正确": "The number in the address is not valid",
    "这个网站不能使用 CourseMate 的接口": "This website may not use the CourseMate API",
    # Courses and files
    "课程不存在或已删除": "This course doesn't exist or has been deleted",
    "资料不存在或已删除": "This file doesn't exist or has been deleted",
    "每个账号最多保存 {n} 份资料，请先删除不需要的资料": "Each account can keep up to {n} files. Delete the ones you no longer need first",
    "内容不存在或已删除": "This item doesn't exist or has been deleted",
    "没能给课程取一个不重复的名称，请换个名称": "Could not find a free name for the course. Please choose another name",
    "检索服务暂时不可用": "Search is not available right now",
    "这份资料已经在这门课里了": "This file is already in the course",
    "资料没有保存成功，请重试": "The file could not be saved. Please try again",
    "这份资料不需要重新处理": "This file doesn't need to be processed again",
    "这份资料正在删除": "This file is being deleted",
    "无法读取这份资料的文字": "The text of this file can't be read",
    "只支持 PDF、PPTX、TXT、MD、SRT 和 VTT 文件": "Only PDF, PPTX, TXT, MD, SRT and VTT files are supported",
    "文件超过 {limit} MB 的上限": "The file is larger than the {limit} MB limit",
    "这个文件不是有效的 PDF": "This file is not a valid PDF",
    "这个文件不是有效的 PPTX": "This file is not a valid PPTX",
    "文件是空的": "The file is empty",
    "资料还没有解析完成": "This file is still being processed",
    "无法读取这份资料的原文件": "The original file can't be read",
    "这份资料里没有可用的文字": "This file contains no usable text",
    # Questions, assignments and notes
    "请输入问题": "Enter a question",
    "向量模型不可用，请检查 EMBEDDING_ 开头的配置": "The embedding model is not available. Check the settings that start with EMBEDDING_",
    "课程资料里没有找到相关内容。可以换个问法，或者先上传包含这部分内容的资料。":
        "Nothing in the course materials matches this. Try asking in another way, or upload material that covers it.",
    "还没有连接大模型，所以没有生成回答。下面是资料里最相关的段落。":
        "No AI model is connected, so there is no written answer. These are the most relevant passages in your materials.",
    "只能评价 AI 的回答": "Only AI answers can be rated",
    "用户反馈：{reason}\n\n回答：{answer}": "User feedback: {reason}\n\nAnswer: {answer}",
    "未填写原因": "no reason given",
    "这份作业已经加入任务清单": "This assignment is already in the task list",
    "{name} 复习笔记": "{name} revision notes",
    "，引文未核实": ", quote not verified",
    "（{source}{mark}）": " ({source}{mark})",
    "知识卡片": "Flashcards",
    "**问：{text}**": "**Q: {text}**",
    "答：{text}": "A: {text}",
    "中英术语对照": "Glossary",
    "中文": "Chinese",
    "解释": "Meaning",
    # Study plan
    "{date} 截止，留出一天余量": "Due {date}, with one day to spare",
    "你自己添加的任务": "A task you added",
    "「{topic}」正确率 {accuracy}（{attempts} 次作答）": "{accuracy} correct on “{topic}” over {attempts} answers",
    "重学薄弱点：{topic}": "Relearn: {topic}",
    "再练一组：{topic}": "Practise again: {topic}",
    "{why}，隔两天再测一次": "{why}. Test again after two days",
    "复习：{name}": "Review: {name}",
    "按资料顺序过一遍重点": "Go through the key points in order",
    "考前总复习：错题和知识卡片": "Final review: mistakes and flashcards",
    "考试前一天只复习，不学新内容": "The day before the exam is for review only",
    "{date} 前没有足够时间": "Not enough time before {date}",
    "{title}（{part}/{parts}）": "{title} ({part}/{parts})",
    # AI models
    "不支持这个大模型服务，请在“连接大模型”页面重新选择": "This AI provider is not supported. Choose another on the AI models page",
    "模型名称不正确，请在“连接大模型”页面检查": "The model name is not valid. Check it on the AI models page",
    "密钥格式不正确，请在“连接大模型”页面重新粘贴": "The key doesn't look right. Paste it again on the AI models page",
    "模型配置有误：请检查 LLM_INPUT_PRICE、LLM_OUTPUT_PRICE 和 LLM_EXTRA_BODY":
        "The model settings are wrong. Check LLM_INPUT_PRICE, LLM_OUTPUT_PRICE and LLM_EXTRA_BODY",
    "模型服务不接受这个密钥，请检查是否复制完整、是否已失效":
        "The provider rejected this key. Check that you copied all of it and that it is still valid",
    "模型账户余额不足，请到服务商的网站充值": "Your model account is out of credit. Add credit on the provider's website",
    "模型服务拒绝了请求。可能是密钥没有权限、免费额度已用完，或当前地区不能使用":
        "The provider refused the request. The key may lack permission, the free quota may be used up, or your region may not be supported",
    "找不到这个模型。请检查模型名称，并确认账户已开通它":
        "This model was not found. Check its name and that your account has access to it",
    "请求太频繁，或者额度、余额已用完。请稍后重试，并到服务商的网站查看余额":
        "Too many requests, or your quota or credit has run out. Try again later and check your balance on the provider's website",
    "模型响应超时，请稍后重试": "The model took too long to answer. Please try again later",
    "连不上模型服务。请检查网络，以及你所在的地区能否使用这个服务":
        "Can't reach the AI provider. Check your network and whether the service works in your region",
    "模型服务返回错误（HTTP {status}），请检查密钥和模型名称，或稍后重试":
        "The provider returned an error (HTTP {status}). Check the key and model name, or try again later",
    "模型服务返回了无法识别的内容": "The provider returned something that can't be read",
    "还没有连接大模型。请先在“连接大模型”页面填写你自己的密钥":
        "No AI model is connected. Enter your own key on the AI models page first",
    "模型输出的格式不正确，请重试": "The model's output had the wrong format. Please try again",
    "便宜，适合先试用": "low cost, good for a first try",
    "便宜，适合日常问答": "low cost, good for everyday questions",
    "效果和成本较均衡": "balances quality and cost",
    "能力更强，价格更高": "more capable, higher price",
    # Evaluation
    "建立课程": "Created a course",
    "上传资料": "Uploaded files",
    "提过问题": "Asked questions",
    "生成笔记": "Created notes",
    "做过练习": "Practised",
    "确认计划": "Confirmed a plan",
    "示例课程：商业智能 BUSI 5001": "Sample course: Business Intelligence BUSI 5001",
    "示例课程：商业智能": "Sample course: Business Intelligence",
    "课程资料和题目都是为本项目自编的，标注在第一次运行前完成。它能比较不同方案，但不能代表真实用户的提问。":
        "The course and the questions were written for this project and labelled before the first run. "
        "They can compare setups, but they don't represent what real users ask.",
    "这门课缺少评测资料：{names}": "This course is missing evaluation files: {names}",
    "资料还在处理，请稍后再开始评测": "Files are still being processed. Start the evaluation a little later",
    "有资料还没有建立向量索引，请先配置向量模型并重试处理":
        "Some files are not indexed. Set up an embedding model and process them again first",
    "还没有连接大模型，只能运行“仅检索”评测": "No AI model is connected, so only search can be evaluated",
    "没有这个 Prompt 版本": "This prompt version doesn't exist",
    "改写": "rewrite",
    "不改写": "no rewrite",
    "仅检索": "search only",
    "人工译文": "human translation",
    "评测记录不存在": "This evaluation doesn't exist",
    "记录不存在": "This record doesn't exist",
    "连续失败，已停止：{error}": "Stopped after repeated failures: {error}",
    "评测运行出错，详情见后端日志": "The evaluation failed. See the server log for details",
    "评测 #{run} · {case}": "Evaluation #{run} · {case}",
    "仅检索，没有生成回答": "Search only, no answer was written",
}
