import xml.etree.ElementTree as ET


def parse_bpmn(file_path: str) -> list:
    """
    Parses a BPMN file to extract all processes and their steps.

    Args:
        file_path (str): Path to the .bpmn file

    Returns:
        list of dict: [
            {
                "process_id": str,
                "process_name": str,
                "steps": [
                    {"id": str, "name": str}
                ]
            },
            ...
        ]
    """
    try:
        tree: ET.ElementTree = ET.parse(file_path)
        root: ET.Element = tree.getroot()

        ns: dict = {"bpmn": "http://www.omg.org/spec/BPMN/20100524/MODEL"}

        processes_data: list = []

        # Helper to map process ID to its name (via participant if available)
        process_names: dict = {}
        for participant in root.findall(".//bpmn:participant", ns):
            p_ref = participant.get("processRef")
            p_name = participant.get("name")
            if p_ref and p_name:
                process_names[p_ref] = p_name

        # Iterate over all process elements
        for process in root.findall(".//bpmn:process", ns):
            p_id = process.get("id")
            p_name = process_names.get(
                p_id, process.get("name", p_id)
            )  # Fallback to ID if no name

            steps: list = []

            # Helper to add step
            def add_step(element):
                name = element.get("name")
                elem_id = element.get("id")
                if name:
                    steps.append({"id": elem_id, "name": name})

            task_types: list = [
                "task",
                "userTask",
                "serviceTask",
                "sendTask",
                "receiveTask",
                "manualTask",
                "businessRuleTask",
                "scriptTask",
            ]

            for t_type in task_types:
                for task in process.findall(f".//bpmn:{t_type}", ns):
                    add_step(task)

            # Only add if it has steps (ignore empty pools/processes)
            if steps:
                processes_data.append(
                    {"process_id": p_id, "process_name": p_name, "steps": steps}
                )

        # Find Root ID (Collaboration ID or First Process ID)
        root_id: str | None = None
        collaboration: ET.Element | None = root.find(".//bpmn:collaboration", ns)
        if collaboration is not None:
            root_id = collaboration.get("id")
        elif processes_data:
            root_id = processes_data[0]["process_id"]

        return processes_data, root_id

    except Exception as e:
        print(f"Error parsing BPMN file {file_path}: {e}")
        return [], None
