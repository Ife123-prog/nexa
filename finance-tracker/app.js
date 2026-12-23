const STORAGE_KEY = "mymoney_transactions";
const BUDGETS_KEY = "mymoney_budgets";
const CURRENCY_KEY = "monetra_currency";

const categories = {
    expense: [
        ["Food", "🍔"],
        ["Transport", "🚗"],
        ["Housing", "⌂"],
        ["Shopping", "🛍"],
        ["Entertainment", "▶"],
        ["Health", "♥"],
        ["Education", "▤"],
        ["Bills", "▣"],
        ["Other", "•••"]
    ],
    income: [
        ["Salary", "💼"],
        ["Freelance", "⚡"],
        ["Investment", "↗"],
        ["Gift", "🎁"],
        ["Other", "•••"]
    ]
};

const now = new Date();
const isoDate = (date) => date.toISOString().slice(0, 10);
const createId = () => globalThis.crypto?.randomUUID?.()
    || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const seedTransactions = [
    { id: createId(), name: "Monthly salary", amount: 850000, type: "income", category: "Salary", date: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)) },
    { id: createId(), name: "Apartment rent", amount: 250000, type: "expense", category: "Housing", date: isoDate(new Date(now.getFullYear(), now.getMonth(), 2)) },
    { id: createId(), name: "Weekly groceries", amount: 32500, type: "expense", category: "Food", date: isoDate(new Date(now.getFullYear(), now.getMonth(), 5)) },
    { id: createId(), name: "Freelance project", amount: 120000, type: "income", category: "Freelance", date: isoDate(new Date(now.getFullYear(), now.getMonth(), 8)) },
    { id: createId(), name: "Internet and utilities", amount: 18400, type: "expense", category: "Bills", date: isoDate(new Date(now.getFullYear(), now.getMonth(), 10)) },
    { id: createId(), name: "Fuel", amount: 28750, type: "expense", category: "Transport", date: isoDate(new Date(now.getFullYear(), now.getMonth(), 12)) }
];

const seedBudgets = [
    { category: "Food", amount: 150000 },
    { category: "Transport", amount: 80000 },
    { category: "Shopping", amount: 100000 }
];

function readStorage(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value ? JSON.parse(value) : fallback;
    } catch {
        return fallback;
    }
}

let transactions = readStorage(STORAGE_KEY, seedTransactions);
let budgets = readStorage(BUDGETS_KEY, seedBudgets);
let selectedCurrency = localStorage.getItem(CURRENCY_KEY) || "NGN";

function saveTransactions() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
}

function saveBudgets() {
    localStorage.setItem(BUDGETS_KEY, JSON.stringify(budgets));
}

function formatCurrency(amount) {
    const locale = selectedCurrency === "NGN" ? "en-NG" : "en-US";
    return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: selectedCurrency,
        maximumFractionDigits: 2
    }).format(amount);
}

function formatDate(dateString) {
    return new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
    }).format(new Date(`${dateString}T00:00:00`));
}

function getCategoryIcon(category, type) {
    const source = type === "income" ? categories.income : categories.expense;
    return source.find(([name]) => name === category)?.[1] || "•••";
}

function isInCurrentMonth(transaction) {
    const date = new Date(`${transaction.date}T00:00:00`);
    return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
}

function renderSummary() {
    const income = transactions
        .filter((item) => item.type === "income")
        .reduce((sum, item) => sum + item.amount, 0);
    const expenses = transactions
        .filter((item) => item.type === "expense")
        .reduce((sum, item) => sum + item.amount, 0);
    const monthlyIncome = transactions
        .filter((item) => item.type === "income" && isInCurrentMonth(item))
        .reduce((sum, item) => sum + item.amount, 0);
    const monthlyExpenses = transactions
        .filter((item) => item.type === "expense" && isInCurrentMonth(item));
    const monthlyExpenseTotal = monthlyExpenses.reduce((sum, item) => sum + item.amount, 0);

    document.getElementById("balanceValue").textContent = formatCurrency(income - expenses);
    document.getElementById("incomeValue").textContent = formatCurrency(monthlyIncome);
    document.getElementById("expenseValue").textContent = formatCurrency(monthlyExpenseTotal);
    document.getElementById("expenseNote").textContent =
        `${monthlyExpenses.length} transaction${monthlyExpenses.length === 1 ? "" : "s"}`;
}

function transactionRow(transaction) {
    const icon = getCategoryIcon(transaction.category, transaction.type);
    const sign = transaction.type === "income" ? "+" : "-";
    return `
        <div class="transaction-row">
            <div class="transaction-icon">${icon}</div>
            <div class="transaction-name">
                <strong>${escapeHtml(transaction.name)}</strong>
                <small>${escapeHtml(transaction.category)}</small>
            </div>
            <span class="transaction-category">${escapeHtml(transaction.category)}</span>
            <span class="transaction-date">${formatDate(transaction.date)}</span>
            <strong class="transaction-amount ${transaction.type}">${sign}${formatCurrency(transaction.amount)}</strong>
            <button class="delete-button" type="button" data-delete="${transaction.id}" aria-label="Delete ${escapeHtml(transaction.name)}">×</button>
        </div>
    `;
}

function renderTransactions() {
    const typeFilter = document.getElementById("typeFilter").value;
    const categoryFilter = document.getElementById("categoryFilter").value;
    const filtered = [...transactions]
        .sort((a, b) => b.date.localeCompare(a.date))
        .filter((item) => typeFilter === "all" || item.type === typeFilter)
        .filter((item) => categoryFilter === "all" || item.category === categoryFilter);

    document.getElementById("recentTransactions").innerHTML =
        transactions.length
            ? [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).map(transactionRow).join("")
            : '<div class="empty-state">No transactions yet.</div>';
    document.getElementById("allTransactions").innerHTML =
        filtered.length
            ? filtered.map(transactionRow).join("")
            : '<div class="empty-state">No transactions match these filters.</div>';
}

function getMonthlySpent(category) {
    return transactions
        .filter((item) =>
            item.type === "expense" &&
            item.category === category &&
            isInCurrentMonth(item)
        )
        .reduce((sum, item) => sum + item.amount, 0);
}

function renderBudgets() {
    const status = document.getElementById("budgetStatus");
    const grid = document.getElementById("budgetGrid");

    if (!budgets.length) {
        status.innerHTML = '<div class="empty-state">No budgets created.</div>';
        grid.innerHTML = '<div class="empty-state">Create a budget to start tracking category limits.</div>';
        return;
    }

    status.innerHTML = budgets.map((budget) => {
        const spent = getMonthlySpent(budget.category);
        const percent = Math.min((spent / budget.amount) * 100, 100);
        const state = percent >= 90 ? "danger" : percent >= 70 ? "warning" : "";
        return `
            <div class="budget-status-item">
                <div class="budget-status-row">
                    <span>${escapeHtml(budget.category)}</span>
                    <strong>${formatCurrency(spent)} / ${formatCurrency(budget.amount)}</strong>
                </div>
                <div class="progress-track">
                    <div class="progress-fill ${state}" style="width:${percent}%"></div>
                </div>
            </div>
        `;
    }).join("");

    grid.innerHTML = budgets.map((budget) => {
        const spent = getMonthlySpent(budget.category);
        const percent = Math.min((spent / budget.amount) * 100, 100);
        const state = percent >= 90 ? "danger" : percent >= 70 ? "warning" : "";
        const remaining = budget.amount - spent;
        const icon = getCategoryIcon(budget.category, "expense");
        return `
            <article class="budget-card">
                <div class="budget-card-header">
                    <div>
                        <span class="budget-card-icon">${icon}</span>
                        <strong>${escapeHtml(budget.category)}</strong>
                    </div>
                    <button class="delete-budget" type="button" data-delete-budget="${escapeHtml(budget.category)}" aria-label="Delete ${escapeHtml(budget.category)} budget">×</button>
                </div>
                <div class="budget-amount">${formatCurrency(spent)} <span style="color:var(--muted);font-size:12px">of ${formatCurrency(budget.amount)}</span></div>
                <div class="progress-track">
                    <div class="progress-fill ${state}" style="width:${percent}%"></div>
                </div>
                <p class="budget-remaining">${remaining >= 0 ? `${formatCurrency(remaining)} remaining` : `${formatCurrency(Math.abs(remaining))} over budget`}</p>
            </article>
        `;
    }).join("");
}

function renderChart(monthCount) {
    const chart = document.getElementById("cashFlowChart");
    const months = [];

    for (let offset = monthCount - 1; offset >= 0; offset--) {
        const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const monthTransactions = transactions.filter((item) => {
            const transactionDate = new Date(`${item.date}T00:00:00`);
            return transactionDate.getMonth() === date.getMonth() &&
                transactionDate.getFullYear() === date.getFullYear();
        });
        const income = monthTransactions
            .filter((item) => item.type === "income")
            .reduce((sum, item) => sum + item.amount, 0);
        const expense = monthTransactions
            .filter((item) => item.type === "expense")
            .reduce((sum, item) => sum + item.amount, 0);
        months.push({
            label: date.toLocaleDateString("en-US", { month: "short" }),
            income,
            expense
        });
    }

    const max = Math.max(...months.map((month) => Math.max(month.income, month.expense)), 1);
    chart.innerHTML = months.map((month) => {
        const incomeHeight = (month.income / max) * 82;
        const expenseHeight = (month.expense / max) * 82;
        return `
            <div class="chart-column" title="${month.label}: income ${formatCurrency(month.income)}, expenses ${formatCurrency(month.expense)}">
                <div class="chart-bar-wrap">
                    <span class="chart-bar chart-income" style="height:${incomeHeight}%"></span>
                    <span class="chart-bar chart-expense" style="height:${expenseHeight}%"></span>
                </div>
                <span class="chart-label">${month.label}</span>
            </div>
        `;
    }).join("");
}

function escapeHtml(value) {
    const element = document.createElement("span");
    element.textContent = value;
    return element.innerHTML;
}

function populateCategorySelects() {
    const transactionCategory = document.getElementById("transactionCategory");
    const categoryFilter = document.getElementById("categoryFilter");
    const budgetCategory = document.getElementById("budgetCategory");
    const type = document.getElementById("transactionType").value;

    const transactionOptions = categories[type]
        .map(([name]) => `<option value="${name}">${name}</option>`)
        .join("");
    transactionCategory.innerHTML = transactionOptions;

    const allNames = [...new Set([
        ...categories.expense.map(([name]) => name),
        ...categories.income.map(([name]) => name)
    ])];
    categoryFilter.innerHTML = '<option value="all">All categories</option>' +
        allNames.map((name) => `<option value="${name}">${name}</option>`).join("");
    budgetCategory.innerHTML = categories.expense
        .map(([name]) => `<option value="${name}">${name}</option>`)
        .join("");
}

function setView(viewName) {
    document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
    document.getElementById(`${viewName}View`).classList.add("active");
    document.querySelectorAll(".nav-item").forEach((item) => {
        item.classList.toggle("active", item.dataset.view === viewName);
    });
    document.querySelectorAll(".mobile-tab").forEach((item) => {
        item.classList.toggle("active", item.dataset.view === viewName);
    });

    const titles = {
        overview: "Financial overview",
        transactions: "Transactions",
        budgets: "Budgets",
        settings: "Settings"
    };
    document.getElementById("pageTitle").textContent = titles[viewName];
    document.getElementById("sidebar").classList.remove("open");
    document.querySelector(".menu-toggle").setAttribute("aria-expanded", "false");
}

function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function refresh() {
    renderSummary();
    renderTransactions();
    renderBudgets();
    renderChart(Number(document.getElementById("chartPeriod").value));
}

document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => setView(item.dataset.view));
});

document.querySelectorAll(".mobile-tab").forEach((item) => {
    item.addEventListener("click", () => setView(item.dataset.view));
});

document.querySelectorAll("[data-view-target]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.viewTarget));
});

document.querySelector(".menu-toggle").addEventListener("click", (event) => {
    const sidebar = document.getElementById("sidebar");
    const open = sidebar.classList.toggle("open");
    event.currentTarget.setAttribute("aria-expanded", String(open));
});

document.getElementById("openTransactionModal").addEventListener("click", () => {
    document.getElementById("transactionDate").value = isoDate(now);
    document.getElementById("transactionModal").showModal();
});

document.getElementById("openBudgetModal").addEventListener("click", () => {
    document.getElementById("budgetModal").showModal();
});

document.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => {
        document.getElementById(button.dataset.close).close();
    });
});

document.querySelectorAll(".type-option").forEach((button) => {
    button.addEventListener("click", () => {
        document.querySelectorAll(".type-option").forEach((option) => {
            option.classList.remove("active");
            option.setAttribute("aria-checked", "false");
        });
        button.classList.add("active");
        button.setAttribute("aria-checked", "true");
        document.getElementById("transactionType").value = button.dataset.type;
        populateCategorySelects();
    });
});

document.getElementById("transactionForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = document.getElementById("transactionName").value.trim();
    const amount = Number(document.getElementById("transactionAmount").value);
    if (!name || amount <= 0) return;

    transactions.push({
        id: createId(),
        name,
        amount,
        type: document.getElementById("transactionType").value,
        category: document.getElementById("transactionCategory").value,
        date: document.getElementById("transactionDate").value
    });
    saveTransactions();
    event.currentTarget.reset();
    document.getElementById("transactionType").value = "expense";
    document.querySelectorAll(".type-option").forEach((option) => {
        option.classList.toggle("active", option.dataset.type === "expense");
        option.setAttribute("aria-checked", String(option.dataset.type === "expense"));
    });
    populateCategorySelects();
    document.getElementById("transactionModal").close();
    refresh();
    showToast("Transaction added");
});

document.getElementById("budgetForm").onsubmit = (event) => {
    event.preventDefault();
    const category = document.getElementById("budgetCategory").value;
    const amount = Number(document.getElementById("budgetAmount").value);
    if (amount <= 0) return;

    const existing = budgets.find((budget) => budget.category === category);
    if (existing) existing.amount = amount;
    else budgets.push({ category, amount });

    saveBudgets();
    event.currentTarget.reset();
    document.getElementById("budgetModal").close();
    refresh();
    showToast(existing ? "Budget updated" : "Budget created");
};

document.addEventListener("click", (event) => {
    const deleteButton = event.target.closest("[data-delete]");
    if (deleteButton) {
        transactions = transactions.filter((item) => item.id !== deleteButton.dataset.delete);
        saveTransactions();
        refresh();
        showToast("Transaction deleted");
    }

    const deleteBudgetButton = event.target.closest("[data-delete-budget]");
    if (deleteBudgetButton) {
        budgets = budgets.filter((item) => item.category !== deleteBudgetButton.dataset.deleteBudget);
        saveBudgets();
        refresh();
        showToast("Budget deleted");
    }
});

document.getElementById("typeFilter").addEventListener("change", renderTransactions);
document.getElementById("categoryFilter").addEventListener("change", renderTransactions);
document.getElementById("chartPeriod").addEventListener("change", (event) => {
    renderChart(Number(event.target.value));
});

document.getElementById("dateLabel").textContent =
    now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

const currencySelect = document.getElementById("currencySelect");
currencySelect.value = selectedCurrency;
currencySelect.addEventListener("change", (event) => {
    selectedCurrency = event.target.value;
    localStorage.setItem(CURRENCY_KEY, selectedCurrency);
    refresh();
    showToast(`Currency changed to ${selectedCurrency}`);
});

document.getElementById("resetData").addEventListener("click", () => {
    if (!window.confirm("Reset all transactions and budgets to the sample data?")) return;
    transactions = seedTransactions.map((item) => ({ ...item }));
    budgets = seedBudgets.map((item) => ({ ...item }));
    saveTransactions();
    saveBudgets();
    refresh();
    showToast("Sample data restored");
});

let installPrompt = null;
window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    document.getElementById("installApp").hidden = false;
});

document.getElementById("installApp").addEventListener("click", async () => {
    if (!installPrompt) {
        showToast("Use your browser menu to install Monetra");
        return;
    }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    document.getElementById("installApp").hidden = true;
});

if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js"));
}

populateCategorySelects();
refresh();
