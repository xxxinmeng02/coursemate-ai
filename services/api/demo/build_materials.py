"""Rebuild the sample course files. The course, school and text are invented for this project.

    pip install reportlab && python demo/build_materials.py
"""
from pathlib import Path

from pptx import Presentation
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

OUT = Path(__file__).with_name("materials")

LECTURE_1 = [
    ("Lecture 1: What Business Intelligence Is For", [
        "BUSI 5001 Business Intelligence. Sample course material written for CourseMate AI.",
        "Business intelligence (BI) is the set of processes and tools that turn operational data into information people use to make decisions. The output of a BI project is a better decision, not a report.",
        "BI answers four kinds of question. Descriptive: what happened? Diagnostic: why did it happen? Predictive: what is likely to happen? Prescriptive: what should we do? Most organisations begin with descriptive questions and only later move to the others.",
        "A useful test before building anything: name the person who will use the result, the decision they will make, and how often they make it. If any of the three is missing, the request is not ready."]),
    ("Operational Systems and Analytical Systems", [
        "Operational systems (OLTP) run the business: they record orders, payments and stock movements. They handle many short transactions, each touching a few rows, and they keep mainly current data.",
        "Analytical systems (OLAP) help people understand the business. They handle fewer but much larger queries that scan and aggregate many rows, and they keep history.",
        "Running heavy analytical queries directly on an operational database is risky. A single report that scans the whole orders table can slow down checkout for customers. This is the main practical reason for keeping a separate analytical store."]),
    ("The Data Warehouse", [
        "A data warehouse is a separate store designed for analysis. Four properties define it.",
        "Subject-oriented: organised around subjects such as customer or product, not around applications. Integrated: data from different systems is made consistent, for example one coding for gender or currency. Time-variant: it keeps history so that change can be studied. Non-volatile: once loaded, data is not normally updated or deleted by users.",
        "Non-volatile does not mean the warehouse never changes. New data is added at every load. It means that existing records are not edited by day-to-day transactions."]),
    ("Warehouse, Data Mart and Data Lake", [
        "A data mart is a smaller store that serves one department or subject, such as sales. A dependent data mart is fed from the central warehouse. An independent data mart is built directly from source systems.",
        "Independent data marts are quick to deliver, but when several departments build their own, the same measure is often defined in different ways. Reports then disagree and people argue about numbers instead of decisions.",
        "A data lake stores raw data of any type in its original form. Structure is applied when the data is read (schema-on-read). A warehouse applies structure before loading (schema-on-write). Without good cataloguing, a lake becomes a data swamp: the data is there, but nobody can find or trust it."]),
    ("Case: Harbour Coffee", [
        "Harbour Coffee is an invented chain with 42 stores that we use throughout this course. Its till system, loyalty app and supplier spreadsheets each hold part of the picture.",
        "The operations manager wants to know which stores waste the most milk. The till system knows what was sold, the supplier spreadsheets know what was delivered, and neither knows the store's opening hours.",
        "In the first pilot, five stores were studied for eight weeks. Waste was highest on Mondays because orders were still based on weekend demand. Changing the Monday order reduced milk waste by 18 percent in the pilot stores."]),
]

LECTURE_2 = [
    ("Lecture 2: Dimensional Modelling", [
        "Dimensional modelling organises data the way people ask questions about it: a measurement, looked at by some descriptive context. Sales by store, by month, by product.",
        "Facts are the measurements, usually numeric, such as quantity sold or sales amount. Dimensions are the context: who, what, where and when.",
        "A fact table holds the measurements together with foreign keys to the dimensions. It is long and narrow. A dimension table holds descriptive attributes. It is short and wide."]),
    ("Declare the Grain First", [
        "The grain states exactly what one row of the fact table represents, for example one product line on one receipt. Declaring the grain is the most important step in the design, and it comes before choosing dimensions or facts.",
        "The four design steps are: select the business process, declare the grain, identify the dimensions, identify the facts.",
        "Choose the lowest grain the source can provide. Detailed rows can always be added up later, but a daily total can never be broken back down into individual receipts.",
        "Never mix grains in one fact table. If a table holds both receipt lines and daily totals, any sum over it will double count."]),
    ("Star Schema and Snowflake Schema", [
        "In a star schema, one fact table is joined directly to denormalised dimension tables. Each dimension is a single join away, so queries are simple and usually fast.",
        "In a snowflake schema, dimensions are normalised into several related tables. Product may point to subcategory, which points to category. This removes repeated text and saves some storage.",
        "The cost of snowflaking is more joins, more complicated queries and a model that business users find harder to read. Because dimension tables are small compared with fact tables, the storage saved is usually minor. Prefer a star schema unless there is a specific reason not to."]),
    ("Slowly Changing Dimensions", [
        "Dimension attributes change over time: a store moves to a new region, a customer changes address. A slowly changing dimension (SCD) strategy decides what happens to history.",
        "Type 1 overwrites the old value. History is lost, and past sales appear under the new value. Use it for correcting mistakes.",
        "Type 2 adds a new row with its own surrogate key and with effective dates. Past facts keep pointing to the old row, so history stays correct. Use it when the business needs to report results as they were at the time.",
        "Type 3 adds a column that holds the previous value. It keeps only limited history, normally one earlier value."]),
    ("Surrogate Keys and Additivity", [
        "A surrogate key is a meaningless integer created by the warehouse. It is needed for Type 2 changes, because the same natural key, such as a store number, appears in several rows.",
        "Additive facts can be summed across every dimension: sales amount is an example. Semi-additive facts can be summed across some dimensions but not across time: stock on hand can be added across stores, but adding Monday's stock to Tuesday's stock is meaningless. Use an average or the closing balance instead.",
        "Non-additive facts, such as a profit margin percentage, cannot be summed at all. Store the numerator and the denominator separately and calculate the ratio after aggregation."]),
]

LECTURE_3 = [
    ("Lecture 3: ETL and Data Quality", [
        "ETL stands for extract, transform, load. Data is taken from the sources, cleaned and reshaped, and then written to the warehouse.",
        "In ELT, raw data is loaded first and transformed inside the warehouse. ELT suits cloud platforms with cheap storage and scalable computing. It also keeps the raw data, so transformations can be rerun when a rule changes.",
        "ETL remains useful when sensitive fields must be removed or masked before the data reaches the warehouse."]),
    ("Full Load and Incremental Load", [
        "A full load replaces all the data every time. It is simple and self-correcting, but slow for large tables.",
        "An incremental load moves only new or changed rows. It is faster, but needs a reliable way to detect change, such as a last-modified timestamp or change data capture (CDC).",
        "A timestamp cannot detect rows that were physically deleted in the source. Change data capture reads the database log and does see deletions.",
        "A load should be idempotent: running it twice gives the same result as running it once. Without this, a retry after a failure creates duplicate rows."]),
    ("Six Dimensions of Data Quality", [
        "Completeness: are required values present? Accuracy: does the value match reality? Consistency: do systems agree with each other? Timeliness: is the data available when it is needed? Validity: does the value follow the format and rules? Uniqueness: is each thing recorded only once?",
        "Validity and accuracy are often confused. A birth date of 1 January 1990 may be perfectly valid and still be wrong. A validity rule can be checked automatically; accuracy needs a comparison with the real world or a trusted source."]),
    ("Handling Missing Values", [
        "First ask why the value is missing. A blank discount may mean no discount, a value nobody recorded, or a system error. These need different treatment.",
        "Options are to remove the row, to fill in a value (imputation), or to keep it and mark it as unknown. In a dimensional model, facts with a missing dimension should point to a special Unknown row rather than hold a null foreign key, so that they do not disappear from joins.",
        "Whatever rule is chosen, record it. An undocumented fix is a future data quality problem."]),
    ("Case: Harbour Coffee Loads", [
        "Harbour Coffee loads till data every night at 2 a.m. Loyalty data arrives through an API every hour.",
        "In March a network failure stopped the nightly load halfway, and an operator ran it again. The load was not idempotent, so 6,300 receipt lines were loaded twice and the sales dashboard overstated revenue for one day.",
        "The fix had two parts: a unique key on receipt number and line number, and a reconciliation check comparing the warehouse total with the till total before the dashboard is refreshed."]),
]

LECTURE_4 = [
    ("Lecture 4: KPIs and Dashboards", [
        "A metric is anything you can measure. A key performance indicator (KPI) is a metric tied to a goal, with a target and an owner who can act on it.",
        "Every KPI is a metric, but most metrics are not KPIs."]),
    ("Leading and Lagging Indicators", [
        "Lagging indicators confirm what has already happened, such as quarterly revenue. They are easy to measure and hard to influence.",
        "Leading indicators give an early signal, such as the number of new loyalty sign-ups. They are easier to influence, but their link to the final result must be tested, not assumed.",
        "Use both. A dashboard with only lagging indicators tells you about a problem when it is too late to respond."]),
    ("Vanity Metrics", [
        "A vanity metric looks impressive but does not support any decision. Total registered users is the classic example: it can only go up.",
        "Replace it with a measure that can fall and that someone can act on, such as the share of users who returned within 30 days.",
        "Ask: if this number changed tomorrow, what would we do differently?"]),
    ("Dashboard Design", [
        "Put the most important number at the top left, where people look first. Limit one screen to roughly five to seven visual elements.",
        "Give every number a comparison: a target, last period or a peer group. A number without a comparison has no meaning.",
        "Use line charts for change over time and bar charts for comparing categories. Avoid pie charts with more than three or four slices.",
        "Never use colour as the only signal, because about 1 in 12 men has some form of colour vision deficiency. Add a label or an icon."]),
    ("Goodhart's Law", [
        "When a measure becomes a target, it ceases to be a good measure.",
        "Harbour Coffee once rewarded store managers for low average service time. Staff began closing orders on the till before drinks were ready. The reported time improved while customers waited longer.",
        "Pair a target with a counter-metric that would reveal gaming. For service time, the store added a weekly customer waiting-time sample."]),
]

ASSIGNMENT = [
    ("BUSI 5001 Assignment 2: Dimensional Model and Dashboard", [
        "Sample assignment written for CourseMate AI. Individual assignment. Weight: 30% of the course grade.",
        "Due date: Friday 19 March 2027, 11:59 pm Adelaide time.",
        "Harbour Coffee wants to reduce waste in its stores. Design a dimensional model and a one-page dashboard that help the operations manager decide which stores need attention each week."]),
    ("What You Must Submit", [
        "1. A report of no more than 2,000 words, excluding references and appendices, as a single PDF.",
        "2. A star schema diagram with at least one fact table and four dimension tables. State the grain of each fact table in one sentence.",
        "3. A one-page dashboard mock-up with at least three KPIs. For each KPI give its formula, target and owner.",
        "4. A data quality plan that identifies at least three risks in the source data and explains how you would detect each one.",
        "Submit through the course site. The file name must be your student number followed by _A2. Use APA 7 referencing with at least five sources, three of which must be academic."]),
    ("Marking Criteria", [
        "Dimensional model, 35%: the grain is clear, facts and dimensions are appropriate, and design choices are justified.",
        "Dashboard and KPIs, 30%: KPIs support a named decision, and the layout follows the principles from Lecture 4.",
        "Data quality plan, 20%: risks are specific to the case and the detection methods are practical.",
        "Communication, 15%: the writing is clear, well organised and correctly referenced."]),
    ("Rules", [
        "Late submissions lose 10% of the available marks per calendar day. After five days the assignment is not accepted.",
        "Generative AI may be used to brainstorm and to check grammar. You must declare the tool and how you used it in an appendix. Submitting generated text as your own analysis is academic misconduct."]),
]

EXAM = """BUSI 5001 Final Exam Information
Sample course material written for CourseMate AI.

The final exam is worth 40% of the course grade. It lasts 120 minutes, with 10 minutes of reading time before it begins. It is a closed-book exam. One double-sided A4 page of handwritten notes is allowed. Calculators are not needed.

Section A has 20 multiple-choice questions worth 20 marks. It covers all four lectures.

Section B has four short-answer questions worth 40 marks in total. One question comes from each lecture. Answers should be 100 to 150 words.

Section C is a case study worth 40 marks. You will be given a short business scenario and asked to declare a grain, draw a star schema and recommend three KPIs. Harbour Coffee will not be the case in the exam.

You must score at least 40% in the exam to pass the course, even if your overall mark is above 50%.
"""


def pdf(name: str, pages: list) -> None:
    styles = getSampleStyleSheet()
    story = []
    for index, (title, paragraphs) in enumerate(pages):
        if index:
            story.append(PageBreak())
        story += [Paragraph(title, styles["Heading1"]), Spacer(1, 12)]
        for text in paragraphs:
            story += [Paragraph(text, styles["BodyText"]), Spacer(1, 8)]
    # Fixed metadata keeps the file, and therefore its hash, identical on rebuild.
    SimpleDocTemplate(str(OUT / name), pagesize=A4, title=pages[0][0],
                      author="CourseMate AI sample", invariant=1).build(story)


def pptx(name: str, pages: list) -> None:
    deck = Presentation()
    for title, paragraphs in pages:
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text = title
        slide.placeholders[1].text = "\n".join(paragraphs)
    deck.save(OUT / name)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    pdf("Lecture 1 - BI and Data Warehousing.pdf", LECTURE_1)
    pdf("Lecture 2 - Dimensional Modelling.pdf", LECTURE_2)
    pdf("Lecture 3 - ETL and Data Quality.pdf", LECTURE_3)
    pptx("Lecture 4 - KPIs and Dashboards.pptx", LECTURE_4)
    pdf("Assignment 2 Specification.pdf", ASSIGNMENT)
    (OUT / "Exam Information.txt").write_text(EXAM, encoding="utf-8")
