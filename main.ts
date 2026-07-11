import {
  App,
  Editor,
  MarkdownView,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TextFileView,
  WorkspaceLeaf,
} from "obsidian";

const VIEW_TYPE_MINDMAP = "mindmap";

interface MindMapNode {
  text: string;
  children: MindMapNode[];
  parent: MindMapNode | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MindMapSettings {
  nodeWidth: number;
  nodeHeight: number;
  hGap: number;
  vGap: number;
  fontSize: number;
}

const DEFAULT_SETTINGS: MindMapSettings = {
  nodeWidth: 140,
  nodeHeight: 36,
  hGap: 60,
  vGap: 16,
  fontSize: 14,
};

const COLORS = [
  { bg: "#4A90D9", fg: "#ffffff" },
  { bg: "#50C878", fg: "#ffffff" },
  { bg: "#F5A623", fg: "#ffffff" },
  { bg: "#E74C3C", fg: "#ffffff" },
  { bg: "#9B59B6", fg: "#ffffff" },
  { bg: "#1ABC9C", fg: "#ffffff" },
  { bg: "#E67E22", fg: "#ffffff" },
  { bg: "#3498DB", fg: "#ffffff" },
];

function colorForDepth(depth: number) {
  return COLORS[depth % COLORS.length];
}

function parseMindMap(source: string): MindMapNode[] {
  const nodeMap = new Map<string, MindMapNode>();
  const roots: MindMapNode[] = [];
  const rootNames = new Set<string>();

  const lines = source.split("\n");

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const parts = line
      .split("->")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (parts.length < 1) continue;

    let prev: MindMapNode | null = null;

    for (let i = 0; i < parts.length; i++) {
      const text = parts[i];
      let node = nodeMap.get(text);

      if (!node) {
        node = {
          text,
          children: [],
          parent: null,
          x: 0,
          y: 0,
          width: 0,
          height: 0,
        };
        nodeMap.set(text, node);
      }

      if (prev) {
        if (prev.children.indexOf(node) === -1) {
          prev.children.push(node);
        }
        if (!node.parent) {
          node.parent = prev;
        } else if (node.parent !== prev && i === parts.length - 1) {
          prev.children.push(node);
        }
      } else {
        if (!rootNames.has(text)) {
          roots.push(node);
          rootNames.add(text);
        }
      }

      prev = node;
    }
  }

  return roots;
}

function layoutTree(
  roots: MindMapNode[],
  settings: MindMapSettings
): { totalWidth: number; totalHeight: number } {
  const { nodeWidth, nodeHeight, hGap, vGap } = settings;
  let currentY = vGap;

  function layout(node: MindMapNode, depth: number): number {
    node.x = depth * (nodeWidth + hGap) + hGap / 2;
    node.width = nodeWidth;
    node.height = nodeHeight;

    if (node.children.length === 0) {
      node.y = currentY;
      currentY += nodeHeight + vGap;
      return node.y + nodeHeight / 2;
    }

    const childCenters: number[] = [];
    for (const child of node.children) {
      childCenters.push(layout(child, depth + 1));
    }

    const minCenter = childCenters[0];
    const maxCenter = childCenters[childCenters.length - 1];
    node.y = (minCenter + maxCenter) / 2 - nodeHeight / 2;

    if (node.y < currentY) {
      const offset = currentY - node.y;
      node.y = currentY;
      shiftSubtree(node, offset);
    }

    currentY = Math.max(currentY, node.y + nodeHeight + vGap);

    return node.y + nodeHeight / 2;
  }

  function shiftSubtree(node: MindMapNode, offset: number) {
    if (offset > 0) {
      node.y += offset;
      currentY = Math.max(currentY, node.y + nodeHeight + vGap);
    }
    for (const child of node.children) {
      shiftSubtree(child, offset);
    }
  }

  for (const root of roots) {
    layout(root, 0);
    currentY += vGap;
  }

  let totalWidth = 0;
  let totalHeight = 0;

  function calcBounds(node: MindMapNode) {
    totalWidth = Math.max(totalWidth, node.x + nodeWidth + hGap);
    totalHeight = Math.max(totalHeight, node.y + nodeHeight + vGap);
    for (const child of node.children) {
      calcBounds(child);
    }
  }

  for (const root of roots) {
    calcBounds(root);
  }

  return { totalWidth, totalHeight };
}

function renderMindMap(
  roots: MindMapNode[],
  el: HTMLElement,
  settings: MindMapSettings,
  onDeleteNode?: (nodeText: string) => void,
  onRenameNode?: (oldText: string, newText: string) => void
) {
  el.empty();
  el.addClass("mindmap-container");

  if (roots.length === 0) {
    el.createEl("p", { text: "No mind map data found." });
    return;
  }

  const { totalWidth, totalHeight } = layoutTree(roots, settings);
  const { nodeWidth, nodeHeight, hGap, fontSize } = settings;

  const container = el.createDiv({ cls: "mindmap-canvas" });
  container.style.width = `${totalWidth}px`;
  container.style.height = `${totalHeight}px`;
  container.style.fontSize = `${fontSize}px`;

  const svg = container.createSvg("svg");
  svg.classList.add("mindmap-canvas-svg");
  svg.setAttr("width", totalWidth.toString());
  svg.setAttr("height", totalHeight.toString());

  function drawConnections(node: MindMapNode) {
    const startX = node.x + nodeWidth;
    const startY = node.y + nodeHeight / 2;

    for (const child of node.children) {
      const endX = child.x;
      const endY = child.y + child.height / 2;
      const controlX = (startX + endX) / 2;
      const controlY1 = startY;
      const controlY2 = endY;

      const path = svg.createSvg("path");
      const d = `M ${startX} ${startY} C ${controlX} ${controlY1}, ${controlX} ${controlY2}, ${endX} ${endY}`;
      path.setAttr("d", d);
      path.setAttr("fill", "none");
      path.setAttr("stroke", "#888");
      path.setAttr("stroke-width", "2");
      path.setAttr("stroke-linecap", "round");
    }

    for (const child of node.children) {
      drawConnections(child);
    }
  }

  for (const root of roots) {
    drawConnections(root);
  }

  const allNodeNames = new Set<string>();
  function collectNames(node: MindMapNode) {
    allNodeNames.add(node.text);
    for (const child of node.children) {
      collectNames(child);
    }
  }
  for (const root of roots) {
    collectNames(root);
  }

  function createNodeElements(node: MindMapNode, depth: number, nodeNames: Set<string>) {
    const nodeEl = container.createDiv({ cls: "mindmap-node" });
    nodeEl.style.left = `${node.x}px`;
    nodeEl.style.top = `${node.y}px`;
    nodeEl.style.width = `${nodeWidth}px`;
    nodeEl.style.height = `${nodeHeight}px`;

    const color = colorForDepth(depth);
    nodeEl.style.backgroundColor = color.bg;
    nodeEl.style.color = color.fg;

    const textSpan = nodeEl.createSpan({ cls: "mindmap-node-text" });
    textSpan.setText(node.text);

    if (onRenameNode) {
      nodeEl.addEventListener("dblclick", (e: MouseEvent) => {
        e.stopPropagation();
        textSpan.style.display = "none";

        const input = nodeEl.createEl("input", {
          type: "text",
          cls: "mindmap-node-edit-input",
        });
        input.value = node.text;
        input.focus();
        input.select();

        let dropdown: HTMLElement | null = null;
        let suggestions: string[] = [];
        let selectedIdx = -1;
        let hasModified = false;

        const getMatches = (): string[] => {
          const val = input.value.trim().toLowerCase();
          const allNames = Array.from(nodeNames).filter((n) => n !== node.text);
          if (!val || !hasModified) return allNames.slice(0, 8);
          return allNames
            .filter((n) => n.toLowerCase().includes(val))
            .slice(0, 8);
        };

        const renderDropdown = () => {
          hideDropdown();
          suggestions = getMatches();
          if (suggestions.length === 0) return;

          dropdown = container.createDiv({ cls: "mindmap-node-autocomplete" });
          dropdown.style.left = `${node.x}px`;
          dropdown.style.top = `${node.y + nodeHeight + 4}px`;
          dropdown.style.width = `${nodeWidth}px`;
          selectedIdx = -1;

          suggestions.forEach((s, i) => {
            const item = dropdown!.createDiv({ cls: "mindmap-node-autocomplete-item" });
            item.setText(s);
            item.addEventListener("mousedown", (me: MouseEvent) => {
              me.preventDefault();
              input.value = s;
              hideDropdown();
              input.focus();
            });
          });
        };

        const hideDropdown = () => {
          if (dropdown) {
            dropdown.remove();
            dropdown = null;
            selectedIdx = -1;
          }
        };

        const highlightItem = (idx: number) => {
          if (!dropdown) return;
          const items = dropdown.querySelectorAll(".mindmap-node-autocomplete-item");
          items.forEach((item, i) => {
            (item as HTMLElement).classList.toggle("mindmap-node-autocomplete-item-active", i === idx);
          });
        };

        const finishEdit = () => {
          hideDropdown();
          const newText = input.value.trim();
          input.remove();
          textSpan.style.display = "";

          if (newText && newText !== node.text) {
            onRenameNode(node.text, newText);
          }
        };

        input.addEventListener("input", () => {
          hasModified = true;
          renderDropdown();
        });

        input.addEventListener("blur", () => {
          setTimeout(() => {
            if (!dropdown || document.activeElement !== input) {
              finishEdit();
            }
          }, 150);
        });

        input.addEventListener("keydown", (ke: KeyboardEvent) => {
          if (ke.key === "Enter") {
            if (dropdown && selectedIdx >= 0 && selectedIdx < suggestions.length) {
              ke.preventDefault();
              input.value = suggestions[selectedIdx];
              hideDropdown();
            } else {
              finishEdit();
            }
          } else if (ke.key === "Escape") {
            if (dropdown) {
              hideDropdown();
            } else {
              input.value = node.text;
              finishEdit();
            }
          } else if (ke.key === "ArrowDown") {
            ke.preventDefault();
            if (dropdown && suggestions.length > 0) {
              selectedIdx = Math.min(selectedIdx + 1, suggestions.length - 1);
              highlightItem(selectedIdx);
            } else {
              hasModified = false;
              renderDropdown();
            }
          } else if (ke.key === "ArrowUp") {
            ke.preventDefault();
            if (dropdown && suggestions.length > 0) {
              selectedIdx = Math.max(selectedIdx - 1, 0);
              highlightItem(selectedIdx);
            }
          } else if (ke.key === "Tab") {
            if (dropdown && selectedIdx >= 0 && selectedIdx < suggestions.length) {
              ke.preventDefault();
              input.value = suggestions[selectedIdx];
              hideDropdown();
            }
          }
          ke.stopPropagation();
        });

        renderDropdown();
      });
    }

    if (onDeleteNode) {
      const deleteBtn = nodeEl.createDiv({ cls: "mindmap-node-delete" });
      deleteBtn.setText("×");
      deleteBtn.addEventListener("click", (e: MouseEvent) => {
        e.stopPropagation();
        onDeleteNode(node.text);
      });
    }

    for (const child of node.children) {
      createNodeElements(child, depth + 1, nodeNames);
    }
  }

  for (const root of roots) {
    createNodeElements(root, 0, allNodeNames);
  }

  requestAnimationFrame(() => {
    el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
    el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) / 2);
  });
}

class MindMapView extends TextFileView {
  private source: string = "";
  private displayEl: HTMLElement | null = null;
  private textareaEl: HTMLTextAreaElement | null = null;
  private editMode: boolean = false;
  private saveTimeout: number | null = null;

  get settings(): MindMapSettings {
    const plugin = (this.app as any).plugins.plugins["obsidian-mindmap"];
    return plugin?.settings ?? DEFAULT_SETTINGS;
  }

  getViewType(): string {
    return VIEW_TYPE_MINDMAP;
  }

  getDisplayText(): string {
    return this.file?.name ?? "Untitled";
  }

  getIcon(): string {
    return "dot-network";
  }

  getViewData(): string {
    return this.textareaEl?.value ?? this.source;
  }

  setViewData(data: string, clear: boolean) {
    this.source = data;
    if (!this.displayEl) {
      this.buildUI();
    }
    if (this.textareaEl) {
      this.textareaEl.value = data;
    }
    this.render();
  }

  clear() {
    this.source = "";
    this.displayEl = null;
    this.textareaEl = null;
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
  }

  async onOpen() {
    this.addAction("pencil", "Edit text", () => this.toggleEditMode());
  }

  async onClose() {
    this.displayEl = null;
    this.textareaEl = null;
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
    }
  }

  toggleEditMode() {
    this.editMode = !this.editMode;
    this.buildUI();

    if (this.editMode && this.textareaEl) {
      this.textareaEl.value = this.source;
      this.textareaEl.focus();
    }
  }

  private buildUI() {
    const container = this.contentEl;
    container.empty();
    container.addClass("mindmap-view-container");

    if (this.editMode) {
      container.removeClass("mindmap-view-container-view");
      const inputPane = container.createDiv({ cls: "mindmap-input-pane" });

      const header = inputPane.createDiv({ cls: "mindmap-input-header" });

      header.createEl("h4", { text: "Source Text" });
      const closeBtn = header.createEl("button", { text: "Done" });
      closeBtn.addClass("mod-cta");
      closeBtn.addEventListener("click", () => this.toggleEditMode());

      this.textareaEl = inputPane.createEl("textarea", {
        cls: "mindmap-input-textarea",
        attr: {
          placeholder:
            "Enter mind map text using arrow syntax:\n\nRoot -> Child A\nRoot -> Child B -> Grandchild\nChild B -> Grandchild 2",
        },
      });
      this.textareaEl.value = this.source;

      this.textareaEl.addEventListener("input", () => {
        this.source = this.textareaEl?.value ?? "";
        this.render();
        this.debouncedSave();
      });

      this.displayEl = container.createDiv({
        cls: "mindmap-display-pane mindmap-display-pane-edit",
      });
    } else {
      this.textareaEl = null;

      container.addClass("mindmap-view-container-view");

      this.displayEl = container.createDiv({
        cls: "mindmap-display-pane mindmap-display-pane-view",
      });

      const inputRow = container.createDiv({ cls: "mindmap-add-node-row" });

      const addInput = inputRow.createEl("input", {
        type: "text",
        placeholder: "Parent -> Child",
        cls: "mindmap-add-node-input",
      });

      const addBtn = inputRow.createEl("button", {
        text: "Add",
        cls: "mod-cta mindmap-add-node-btn",
      });

      const handleAdd = () => {
        const value = addInput.value.trim();
        if (!value) return;
        this.source = this.source ? this.source + "\n" + value : value;
        addInput.value = "";
        this.render();
        this.debouncedSave();
      };

      let addDropdown: HTMLElement | null = null;
      let addSuggestions: string[] = [];
      let addSelectedIdx = -1;

      const getNodeNames = (): string[] => {
        const roots = parseMindMap(this.source);
        const names = new Set<string>();
        function collect(n: MindMapNode) {
          names.add(n.text);
          for (const c of n.children) collect(c);
        }
        for (const r of roots) collect(r);
        return Array.from(names);
      };

      const getCurrentSegment = (): string => {
        const val = addInput.value;
        const lastArrow = val.lastIndexOf("->");
        return lastArrow >= 0 ? val.substring(lastArrow + 2).trim() : val.trim();
      };

      const renderAddDropdown = () => {
        hideAddDropdown();
        const segment = getCurrentSegment().toLowerCase();
        const allNames = getNodeNames();
        addSuggestions = segment
          ? allNames.filter((n) => n.toLowerCase().includes(segment)).slice(0, 8)
          : allNames.slice(0, 8);
        if (addSuggestions.length === 0) return;

        addDropdown = container.createDiv({ cls: "mindmap-add-autocomplete" });
        const inputRect = inputRow.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        addDropdown.style.left = `${inputRect.left - containerRect.left}px`;
        addDropdown.style.top = `${inputRect.bottom - containerRect.top + 2}px`;
        addDropdown.style.width = `${inputRow.offsetWidth}px`;
        addSelectedIdx = -1;

        addSuggestions.forEach((s, i) => {
          const item = addDropdown!.createDiv({ cls: "mindmap-add-autocomplete-item" });
          item.setText(s);
          item.addEventListener("mousedown", (me: MouseEvent) => {
            me.preventDefault();
            const val = addInput.value;
            const lastArrow = val.lastIndexOf("->");
            addInput.value = lastArrow >= 0
              ? val.substring(0, lastArrow + 2) + " " + s
              : s;
            hideAddDropdown();
            addInput.focus();
          });
        });
      };

      const hideAddDropdown = () => {
        if (addDropdown) {
          addDropdown.remove();
          addDropdown = null;
          addSelectedIdx = -1;
        }
      };

      const highlightAddItem = (idx: number) => {
        if (!addDropdown) return;
        const items = addDropdown.querySelectorAll(".mindmap-add-autocomplete-item");
        items.forEach((item, i) => {
          (item as HTMLElement).classList.toggle("mindmap-add-autocomplete-item-active", i === idx);
        });
      };

      addInput.addEventListener("input", renderAddDropdown);
      addInput.addEventListener("blur", () => {
        setTimeout(hideAddDropdown, 150);
      });
      addInput.addEventListener("focus", renderAddDropdown);

      addInput.addEventListener("keydown", (e: KeyboardEvent) => {
        if (e.key === "Enter") {
          if (addDropdown && addSelectedIdx >= 0 && addSelectedIdx < addSuggestions.length) {
            e.preventDefault();
            const val = addInput.value;
            const lastArrow = val.lastIndexOf("->");
            addInput.value = lastArrow >= 0
              ? val.substring(0, lastArrow + 2) + " " + addSuggestions[addSelectedIdx]
              : addSuggestions[addSelectedIdx];
            hideAddDropdown();
          } else {
            handleAdd();
          }
        } else if (e.key === "Escape") {
          if (addDropdown) {
            hideAddDropdown();
          }
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          if (addDropdown && addSuggestions.length > 0) {
            addSelectedIdx = Math.min(addSelectedIdx + 1, addSuggestions.length - 1);
            highlightAddItem(addSelectedIdx);
          } else {
            renderAddDropdown();
          }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (addDropdown && addSuggestions.length > 0) {
            addSelectedIdx = Math.max(addSelectedIdx - 1, 0);
            highlightAddItem(addSelectedIdx);
          }
        } else if (e.key === "Tab") {
          if (addDropdown && addSelectedIdx >= 0 && addSelectedIdx < addSuggestions.length) {
            e.preventDefault();
            const val = addInput.value;
            const lastArrow = val.lastIndexOf("->");
            addInput.value = lastArrow >= 0
              ? val.substring(0, lastArrow + 2) + " " + addSuggestions[addSelectedIdx]
              : addSuggestions[addSelectedIdx];
            hideAddDropdown();
          }
        }
      });

      addBtn.addEventListener("click", handleAdd);
    }

    this.render();
  }

  private debouncedSave() {
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.saveTimeout = window.setTimeout(() => {
      this.requestSave();
    }, 500);
  }

  private render() {
    if (!this.displayEl) return;
    const roots = parseMindMap(this.source);
    renderMindMap(roots, this.displayEl, this.settings, (nodeText: string) => {
      this.deleteNode(nodeText);
    }, (oldText: string, newText: string) => {
      this.renameNode(oldText, newText);
    });
  }

  private deleteNode(nodeText: string) {
    const lines = this.source.split("\n");
    const filtered = lines.filter((line) => {
      const parts = line
        .split("->")
        .map((s) => s.trim());
      return !parts.includes(nodeText);
    });
    this.source = filtered.join("\n");
    this.render();
    this.debouncedSave();
  }

  private renameNode(oldText: string, newText: string) {
    const lines = this.source.split("\n");
    const updated = lines.map((line) => {
      const parts = line
        .split("->")
        .map((s) => s.trim());
      const newParts = parts.map((p) => (p === oldText ? newText : p));
      return newParts.join(" -> ");
    });
    this.source = updated.join("\n");
    this.render();
    this.debouncedSave();
  }
}

export default class MindMapPlugin extends Plugin {
  settings: MindMapSettings;

  async onload() {
    await this.loadSettings();

    this.registerExtensions(["mindmap"], VIEW_TYPE_MINDMAP);
    this.registerView(VIEW_TYPE_MINDMAP, (leaf) => new MindMapView(leaf));

    this.addCommand({
      id: "new-mindmap",
      name: "Create new mind map",
      callback: async () => {
        await this.newMindMap();
      },
    });

    this.addCommand({
      id: "create-mindmap",
      name: "Create mind map from text",
      editorCallback: (editor: Editor, view: MarkdownView) => {
        const selection = editor.getSelection();
        if (selection.trim()) {
          const block = "```mindmap\n" + selection + "\n```\n";
          editor.replaceSelection(block);
        } else {
          new MindMapModal(this.app, (text: string) => {
            const block = "```mindmap\n" + text + "\n```\n";
            const cursor = editor.getCursor();
            editor.replaceRange(block, cursor);
          }).open();
        }
      },
    });

    this.addSettingTab(new MindMapSettingTab(this.app, this));

    this.addRibbonIcon("dot-network", "Create new mind map", () => {
      this.newMindMap();
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        menu.addItem((item) => {
          item
            .setTitle("New mind map")
            .setIcon("dot-network")
            .onClick(() => this.newMindMap());
        });
      })
    );

    console.log("Mind Map Plugin loaded");
  }

  onunload() {
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_MINDMAP);
    console.log("Mind Map Plugin unloaded");
  }

  async newMindMap() {
    let index = 1;
    let filename = `Untitled.mindmap`;
    while (this.app.vault.getAbstractFileByPath(filename)) {
      filename = `Untitled ${index}.mindmap`;
      index++;
    }

    const file = await this.app.vault.create(
      filename,
      "Root -> Child A\nRoot -> Child B -> Grandchild\nChild B -> Grandchild 2"
    );

    const leaf = this.app.workspace.getLeaf();
    await leaf.openFile(file, { state: { mode: "source" } });

    const view = leaf.view as MindMapView;
    if (view && view.setViewData) {
      view.setViewData("Root -> Child A\nRoot -> Child B -> Grandchild\nChild B -> Grandchild 2", false);
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

class MindMapModal extends Modal {
  onSubmit: (text: string) => void;

  constructor(app: App, onSubmit: (text: string) => void) {
    super(app);
    this.onSubmit = onSubmit;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "Create Mind Map" });
    contentEl.createEl("p", {
      text: "Enter mind map data using arrow syntax. Example:",
    });
    contentEl.createEl("pre", {
      text: "Root -> Child A\nRoot -> Child B -> Grandchild\nChild B -> Grandchild 2",
    });

    const textarea = contentEl.createEl("textarea", {
      cls: "mindmap-input mindmap-modal-textarea",
      attr: {
        rows: "12",
      },
    });

    const buttonContainer = contentEl.createDiv({ cls: "mindmap-modal-buttons" });

    const cancelBtn = buttonContainer.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());

    const submitBtn = buttonContainer.createEl("button", {
      text: "Create",
      cls: "mod-cta",
    });
    submitBtn.addEventListener("click", () => {
      const text = textarea.value.trim();
      if (text) {
        this.onSubmit(text);
        this.close();
      } else {
        new Notice("Please enter some mind map data.");
      }
    });

    textarea.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        submitBtn.click();
      }
    });
  }

  onClose() {
    const { contentEl } = this;
    contentEl.empty();
  }
}

class MindMapSettingTab extends PluginSettingTab {
  plugin: MindMapPlugin;

  constructor(app: App, plugin: MindMapPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Mind Map Settings" });

    new Setting(containerEl)
      .setName("Node width")
      .setDesc("Width of each node in pixels")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.nodeWidth.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.nodeWidth = num;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("Node height")
      .setDesc("Height of each node in pixels")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.nodeHeight.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.nodeHeight = num;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("Horizontal gap")
      .setDesc("Gap between columns in pixels")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.hGap.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.hGap = num;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("Vertical gap")
      .setDesc("Gap between rows in pixels")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.vGap.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.vGap = num;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("Font size")
      .setDesc("Font size for node text in pixels")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.fontSize.toString())
          .onChange(async (value) => {
            const num = parseInt(value);
            if (!isNaN(num) && num > 0) {
              this.plugin.settings.fontSize = num;
              await this.plugin.saveSettings();
            }
          })
      );
  }
}
