import plistlib, uuid

def u():
    return str(uuid.uuid4()).upper()

def item_prop(prop):
    return {
        "Value": {
            "Type": "Variable",
            "VariableName": "Repeat Item",
            "Aggrandizements": [
                {"Type": "WFPropertyVariableAggrandizement", "PropertyName": prop}
            ],
        },
        "WFSerializationType": "WFTextTokenAttachment",
    }

group = u()
start_id, end_id = u(), u()

find = {
    "WFWorkflowActionIdentifier": "is.workflow.actions.filter.health.quantity",
    "WFWorkflowActionParameters": {
        "WFContentItemSortProperty": "Start Date",
        "WFContentItemSortOrder": "Oldest First",
        "WFContentItemFilter": {
            "Value": {
                "WFActionParameterFilterPrefix": 1,
                "WFContentPredicateBoundedDate": False,
                "WFActionParameterFilterTemplates": [
                    {
                        "Property": "Type",
                        "Operator": 4,
                        "Values": {"Enumeration": {"Value": "Sleep", "WFSerializationType": "WFStringSubstitutableState"}},
                        "Removable": False,
                    },
                    {
                        "Property": "Start Date",
                        "Operator": 1002,
                        "Values": {"Unit": 16, "Number": "1"},
                        "Removable": True,
                    },
                ],
            },
            "WFSerializationType": "WFContentPredicateTableTemplate",
        },
    },
}

repeat_start = {
    "WFWorkflowActionIdentifier": "is.workflow.actions.repeat.each",
    "WFWorkflowActionParameters": {"GroupingIdentifier": group, "WFControlFlowMode": 0},
}

def fmt(prop, out_id, name):
    return {
        "WFWorkflowActionIdentifier": "is.workflow.actions.format.date",
        "WFWorkflowActionParameters": {
            "UUID": out_id,
            "CustomOutputName": name,
            "WFDateFormatStyle": "ISO 8601",
            "WFDate": {
                "Value": item_prop(prop)["Value"],
                "WFSerializationType": "WFTextTokenAttachment",
            },
        },
    }

def out_ref(out_id, name):
    return {"Type": "ActionOutput", "OutputUUID": out_id, "OutputName": name}

line_text = {
    "WFWorkflowActionIdentifier": "is.workflow.actions.gettext",
    "WFWorkflowActionParameters": {
        "UUID": u(),
        "CustomOutputName": "Line",
        "WFTextActionText": {
            "Value": {
                "string": "￼,￼,￼",
                "attachmentsByRange": {
                    "{0, 1}": out_ref(start_id, "Start"),
                    "{2, 1}": out_ref(end_id, "End"),
                    "{4, 1}": item_prop("Value")["Value"],
                },
            },
            "WFSerializationType": "WFTextTokenString",
        },
    },
}
line_id = line_text["WFWorkflowActionParameters"]["UUID"]

append = {
    "WFWorkflowActionIdentifier": "is.workflow.actions.file.append",
    "WFWorkflowActionParameters": {
        "WFFileStorageService": "iCloud Drive",
        "WFFilePath": "log-to-calendar/sleep.csv",
        "WFInput": {
            "Value": out_ref(line_id, "Line"),
            "WFSerializationType": "WFTextTokenAttachment",
        },
    },
}

repeat_end = {
    "WFWorkflowActionIdentifier": "is.workflow.actions.repeat.each",
    "WFWorkflowActionParameters": {"GroupingIdentifier": group, "WFControlFlowMode": 2},
}

doc = {
    "WFWorkflowClientVersion": "2900",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 463140863, "WFWorkflowIconGlyphNumber": 59511},
    "WFWorkflowImportQuestions": [],
    "WFWorkflowTypes": [],
    "WFWorkflowInputContentItemClasses": [],
    "WFWorkflowActions": [
        find,
        repeat_start,
        fmt("Start Date", start_id, "Start"),
        fmt("End Date", end_id, "End"),
        line_text,
        append,
        repeat_end,
    ],
}

with open("Log sleep.unsigned.shortcut", "wb") as f:
    plistlib.dump(doc, f, fmt=plistlib.FMT_BINARY)
