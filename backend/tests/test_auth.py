from pathlib import Path
import re
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import inspect as sa_inspect

from app import create_app
from extensions import db
import models
from models.identity import Role, User
from models.sales import Sale


@pytest.fixture
def app():
    application = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": "sqlite://",
            "JWT_SECRET_KEY": "test-key-not-for-production-32-bytes-minimum",
        }
    )
    with application.app_context():
        db.create_all()
        owner_role = Role(name="owner")
        staff_role = Role(name="staff")
        owner = User(
            role=owner_role,
            username="owner",
            email="owner@example.com",
            full_name="Test Owner",
        )
        owner.set_password("owner-password-123")
        staff = User(
            role=staff_role,
            username="staff",
            email="staff@example.com",
            full_name="Test Staff",
        )
        staff.set_password("staff-password-123")
        db.session.add_all([owner_role, staff_role, owner, staff])
        db.session.commit()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


def _token(client, email, password):
    response = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
    )
    assert response.status_code == 200
    return response.json["access_token"]


def test_login_uses_generic_failure_and_returns_public_user(client):
    response = client.post(
        "/api/auth/login",
        json={"email": "owner@example.com", "password": "wrong-password"},
    )
    assert response.status_code == 401
    assert response.json == {"error": "Invalid email or password"}

    token = _token(client, "OWNER@example.com", "owner-password-123")
    response = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    assert response.json["user"]["role"] == "owner"
    assert "password_hash" not in response.json["user"]


def test_business_analytics_requires_owner_role(client):
    assert client.get("/api/overview").status_code == 401

    staff_token = _token(client, "staff@example.com", "staff-password-123")
    response = client.get("/api/overview", headers={"Authorization": f"Bearer {staff_token}"})
    assert response.status_code == 403

    owner_token = _token(client, "owner@example.com", "owner-password-123")
    response = client.get("/api/overview", headers={"Authorization": f"Bearer {owner_token}"})
    assert response.status_code == 200


def test_only_owner_can_create_staff_accounts(client):
    staff_token = _token(client, "staff@example.com", "staff-password-123")
    response = client.post(
        "/api/auth/users",
        json={
            "full_name": "New Staff",
            "username": "newstaff",
            "email": "newstaff@example.com",
            "password": "new-staff-password-123",
        },
        headers={"Authorization": f"Bearer {staff_token}"},
    )
    assert response.status_code == 403

    owner_token = _token(client, "owner@example.com", "owner-password-123")
    response = client.post(
        "/api/auth/users",
        json={
            "full_name": "New Staff",
            "username": "newstaff",
            "email": "newstaff@example.com",
            "password": "new-staff-password-123",
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert response.status_code == 201
    assert response.json["user"]["role"] == "staff"
    assert "password_hash" not in response.json["user"]


def test_public_registration_creates_staff_account(client):
    response = client.post(
        "/api/auth/register",
        json={
            "full_name": "Public Staff",
            "username": "publicstaff",
            "email": "publicstaff@example.com",
            "password": "public-staff-password-123",
        },
    )
    assert response.status_code == 201
    assert response.json["user"]["role"] == "staff"

    duplicate = client.post(
        "/api/auth/register",
        json={
            "full_name": "Duplicate Staff",
            "username": "PUBLICSTAFF",
            "email": "PUBLICSTAFF@example.com",
            "password": "duplicate-password-123",
        },
    )
    assert duplicate.status_code == 409

    login = client.post(
        "/api/auth/login",
        json={"email": "publicstaff@example.com", "password": "public-staff-password-123"},
    )
    assert login.status_code == 200
    assert login.json["user"]["role"] == "staff"


def test_password_validation_and_inactive_accounts(client, app):
    owner_token = _token(client, "owner@example.com", "owner-password-123")
    response = client.post(
        "/api/auth/users",
        json={
            "full_name": "Short Password",
            "username": "short",
            "email": "short@example.com",
            "password": "short",
        },
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert response.status_code == 400

    with app.app_context():
        staff = User.query.filter_by(email="staff@example.com").one()
        staff.is_active = False
        db.session.commit()
    response = client.post(
        "/api/auth/login",
        json={"email": "staff@example.com", "password": "staff-password-123"},
    )
    assert response.status_code == 401


def test_reset_owner_access_cli_updates_local_owner_credentials(app, client):
    runner = app.test_cli_runner()
    result = runner.invoke(
        args=["reset-owner-access"],
        input="new-owner@example.com\n\n\nnew-owner-password-123\nnew-owner-password-123\ny\n",
    )
    assert result.exit_code == 0, result.output
    assert "Owner credentials updated." in result.output

    old_login = client.post(
        "/api/auth/login",
        json={"email": "owner@example.com", "password": "owner-password-123"},
    )
    assert old_login.status_code == 401
    new_login = client.post(
        "/api/auth/login",
        json={"email": "new-owner@example.com", "password": "new-owner-password-123"},
    )
    assert new_login.status_code == 200


def test_owner_can_import_synthetic_customer_and_supplier_csv(client):
    staff_token = _token(client, "staff@example.com", "staff-password-123")
    staff_headers = {"Authorization": f"Bearer {staff_token}"}
    assert client.post("/api/operations/customers/import-csv", json={}, headers=staff_headers).status_code == 403
    assert client.post("/api/operations/suppliers/import-csv", json={}, headers=staff_headers).status_code == 403

    owner_token = _token(client, "owner@example.com", "owner-password-123")
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    customers = client.post("/api/operations/customers/import-csv", json={}, headers=owner_headers)
    suppliers = client.post("/api/operations/suppliers/import-csv", json={}, headers=owner_headers)
    assert customers.status_code == 200
    assert customers.json["imported"] == 300
    assert suppliers.status_code == 200
    assert suppliers.json["imported"] == 20

    customers_again = client.post("/api/operations/customers/import-csv", json={}, headers=owner_headers)
    suppliers_again = client.post("/api/operations/suppliers/import-csv", json={}, headers=owner_headers)
    assert customers_again.json["imported"] == 0
    assert customers_again.json["skipped"] == 300
    assert suppliers_again.json["imported"] == 0
    assert suppliers_again.json["skipped"] == 20


def test_owner_can_import_synthetic_product_csv(client):
    staff_token = _token(client, "staff@example.com", "staff-password-123")
    denied = client.post(
        "/api/operations/products/import-csv",
        json={},
        headers={"Authorization": f"Bearer {staff_token}"},
    )
    assert denied.status_code == 403

    owner_token = _token(client, "owner@example.com", "owner-password-123")
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    first = client.post("/api/operations/products/import-csv", json={}, headers=owner_headers)
    assert first.status_code == 200
    assert first.json["imported"] == 150
    assert first.json["skipped"] == 0

    second = client.post("/api/operations/products/import-csv", json={}, headers=owner_headers)
    assert second.status_code == 200
    assert second.json["imported"] == 0
    assert second.json["skipped"] == 150


def test_owner_can_import_synthetic_sales_and_purchases(client):
    owner_token = _token(client, "owner@example.com", "owner-password-123")
    owner_headers = {"Authorization": f"Bearer {owner_token}"}

    assert client.post("/api/operations/products/import-csv", json={}, headers=owner_headers).status_code == 200
    assert client.post("/api/operations/customers/import-csv", json={}, headers=owner_headers).status_code == 200
    assert client.post("/api/operations/suppliers/import-csv", json={}, headers=owner_headers).status_code == 200

    sales = client.post("/api/operations/sales/import-csv", json={}, headers=owner_headers)
    purchases = client.post("/api/operations/purchases/import-csv", json={}, headers=owner_headers)
    assert sales.status_code == 200
    assert sales.json["imported_lines"] == 5000
    assert purchases.status_code == 200
    assert purchases.json["imported"] == 500

    sales_again = client.post("/api/operations/sales/import-csv", json={}, headers=owner_headers)
    purchases_again = client.post("/api/operations/purchases/import-csv", json={}, headers=owner_headers)
    assert sales_again.json["imported_lines"] == 0
    assert purchases_again.json["imported"] == 0


def test_postgresql_baseline_covers_all_orm_tables():
    schema_path = Path(__file__).resolve().parents[2] / "database" / "postgresql_schema.sql"
    schema = schema_path.read_text(encoding="utf-8")
    ddl_tables = set(re.findall(r"CREATE TABLE\s+([a-z_]+)", schema, flags=re.IGNORECASE))
    assert ddl_tables == set(db.metadata.tables)


def test_sqlite_migrations_create_credit_payment_fields(tmp_path):
    database_path = (tmp_path / "credit-migration.sqlite").as_posix()
    application = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{database_path}",
            "JWT_SECRET_KEY": "test-key-not-for-production-32-bytes-minimum",
        }
    )
    result = application.test_cli_runner().invoke(args=["db", "upgrade"])
    assert result.exit_code == 0, result.output
    with application.app_context():
        inspector = sa_inspect(db.engine)
        payment_columns = {column["name"] for column in inspector.get_columns("payments")}
        payment_indexes = {index["name"] for index in inspector.get_indexes("payments")}
        assert {"idempotency_key", "request_fingerprint"} <= payment_columns
        assert "uq_payments_idempotency_key" in payment_indexes


def test_sale_is_atomic_idempotent_and_supports_partial_payment(client):
    owner_token = _token(client, "owner@example.com", "owner-password-123")
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    product_response = client.post(
        "/api/operations/products",
        json={
            "product_code": "BRK-001",
            "name": "Brake Pad Set",
            "category": "Brakes",
            "brand": "Toyota",
            "unit_cost_lkr": 50,
            "retail_price_lkr": 100,
            "wholesale_price_lkr": 90,
            "initial_stock": 5,
            "minimum_stock_level": 1,
            "maximum_stock_level": 8,
        },
        headers=owner_headers,
    )
    assert product_response.status_code == 201
    product_id = product_response.json["item"]["id"]

    staff_token = _token(client, "staff@example.com", "staff-password-123")
    staff_headers = {"Authorization": f"Bearer {staff_token}"}
    customer_response = client.post(
        "/api/operations/customers",
        json={"name": "Walk-in Customer", "customer_type": "retail"},
        headers=staff_headers,
    )
    assert customer_response.status_code == 201
    customer_id = customer_response.json["item"]["id"]

    sale_payload = {
        "idempotency_key": "test-sale-request-001",
        "customer_id": customer_id,
        "items": [{"product_id": product_id, "quantity": 2}],
        "amount_paid_lkr": 50,
        "payment_method": "cash",
    }
    sale_response = client.post("/api/sales", json=sale_payload, headers=staff_headers)
    assert sale_response.status_code == 201
    sale = sale_response.json["sale"]
    assert sale["total_amount_lkr"] == 200
    assert sale["amount_paid_lkr"] == 50
    assert sale["balance_due_lkr"] == 150
    assert sale["payment_status"] == "partially_paid"
    initial_invoice_detail = client.get(
        f"/api/invoices/{sale['invoice_number']}",
        headers=staff_headers,
    )
    assert initial_invoice_detail.status_code == 200
    assert initial_invoice_detail.json["sale"]["previous_outstanding_lkr"] == 0
    assert initial_invoice_detail.json["sale"]["total_customer_outstanding_lkr"] == 150

    repeated = client.post("/api/sales", json=sale_payload, headers=staff_headers)
    assert repeated.status_code == 201
    assert repeated.json["sale"]["invoice_number"] == sale["invoice_number"]

    product_after_sale = client.get(
        f"/api/products/lookup?search=BRK-001",
        headers=staff_headers,
    )
    assert product_after_sale.json["items"][0]["current_stock"] == 3

    credit_headers = {"Authorization": f"Bearer {staff_token}"}
    credit_response = client.get("/api/credit", headers=credit_headers)
    assert credit_response.status_code == 200
    credit_customer = next(
        row for row in credit_response.json["customers"]
        if row["customer_id"] == customer_response.json["item"]["customer_code"]
    )
    assert credit_customer["outstanding_balance_lkr"] == 150
    assert credit_customer["total_purchase_amount_lkr"] == 200
    assert credit_customer["total_amount_paid_lkr"] == 50
    assert credit_response.json["summary"]["partially_paid_invoices"] == 1

    owner_sale_response = client.post(
        "/api/sales",
        json={
            "idempotency_key": "owner-credit-sale-001",
            "customer_id": customer_id,
            "items": [{"product_id": product_id, "quantity": 1}],
        },
        headers=owner_headers,
    )
    assert owner_sale_response.status_code == 201
    staff_invoice_before_payment = client.get(
        f"/api/invoices/{sale['invoice_number']}",
        headers=staff_headers,
    )
    assert staff_invoice_before_payment.status_code == 200
    assert staff_invoice_before_payment.json["sale"]["previous_outstanding_lkr"] == 100
    assert staff_invoice_before_payment.json["sale"]["balance_due_lkr"] == 150
    assert staff_invoice_before_payment.json["sale"]["total_customer_outstanding_lkr"] == 250
    owner_invoice_before_payment = client.get(
        f"/api/invoices/{owner_sale_response.json['sale']['invoice_number']}",
        headers=owner_headers,
    )
    assert owner_invoice_before_payment.json["sale"]["previous_outstanding_lkr"] == 150
    assert owner_invoice_before_payment.json["sale"]["total_customer_outstanding_lkr"] == 250

    staff_credit = client.get("/api/credit", headers=credit_headers).json
    assert [row["invoice_number"] for row in staff_credit["invoices"]] == [sale["invoice_number"]]
    owner_credit = client.get(
        "/api/credit",
        headers={"Authorization": f"Bearer {owner_token}"},
    ).json
    assert owner_credit["summary"]["total_outstanding_lkr"] == 250
    assert len(owner_credit["invoices"]) == 2
    assert client.get(
        f"/api/invoices/{owner_sale_response.json['sale']['invoice_number']}",
        headers=staff_headers,
    ).status_code == 404

    customer_credit = client.get(
        f"/api/credit/customers/{customer_id}",
        headers=credit_headers,
    )
    assert customer_credit.status_code == 200
    assert customer_credit.json["open_invoices"][0]["payment_status"] == "partially_paid"

    payment_payload = {
        "amount_lkr": 150,
        "payment_method": "bank_transfer",
        "payment_date": datetime.now(ZoneInfo("Asia/Colombo")).date().isoformat(),
        "reference_number": "BANK-001",
    }
    payment_headers = {
        **staff_headers,
        "Idempotency-Key": "test-payment-request-001",
    }
    payment_response = client.post(
        f"/api/invoices/{sale['invoice_number']}/payments",
        json=payment_payload,
        headers=payment_headers,
    )
    assert payment_response.status_code == 201
    assert payment_response.json["sale"]["payment_status"] == "paid"
    repeated_payment = client.post(
        f"/api/invoices/{sale['invoice_number']}/payments",
        json=payment_payload,
        headers=payment_headers,
    )
    assert repeated_payment.status_code == 201
    assert repeated_payment.json["payment"]["id"] == payment_response.json["payment"]["id"]

    conflicting_payment = client.post(
        f"/api/invoices/{sale['invoice_number']}/payments",
        json={**payment_payload, "amount_lkr": 149},
        headers=payment_headers,
    )
    assert conflicting_payment.status_code == 409
    excessive_payment = client.post(
        f"/api/invoices/{sale['invoice_number']}/payments",
        json={**payment_payload, "amount_lkr": 1},
        headers={**staff_headers, "Idempotency-Key": "test-payment-request-002"},
    )
    assert excessive_payment.status_code == 400

    customer_credit = client.get(
        f"/api/credit/customers/{customer_id}",
        headers=credit_headers,
    )
    assert customer_credit.json["summary"]["outstanding_balance_lkr"] == 0
    assert customer_credit.json["paid_invoices"][0]["payment_status"] == "paid"
    assert len(customer_credit.json["payment_history"]) == 2
    staff_invoice_after_payment = client.get(
        f"/api/invoices/{sale['invoice_number']}",
        headers=staff_headers,
    )
    assert staff_invoice_after_payment.json["sale"]["balance_due_lkr"] == 0
    assert staff_invoice_after_payment.json["sale"]["previous_outstanding_lkr"] == 100
    assert staff_invoice_after_payment.json["sale"]["total_customer_outstanding_lkr"] == 100

    with client.application.app_context():
        returned_invoice = db.session.get(Sale, owner_sale_response.json["sale"]["id"])
        returned_invoice.status = "returned"
        db.session.commit()
    staff_invoice_after_return = client.get(
        f"/api/invoices/{sale['invoice_number']}",
        headers=staff_headers,
    )
    assert staff_invoice_after_return.json["sale"]["previous_outstanding_lkr"] == 0
    assert staff_invoice_after_return.json["sale"]["total_customer_outstanding_lkr"] == 0

    for export_format in ("csv", "xlsx", "pdf"):
        export_response = client.get(f"/api/credit/export/{export_format}", headers=credit_headers)
        assert export_response.status_code == 200

    insufficient = client.post(
        "/api/sales",
        json={
            "idempotency_key": "test-sale-request-002",
            "customer_id": customer_id,
            "items": [{"product_id": product_id, "quantity": 4}],
        },
        headers=staff_headers,
    )
    assert insufficient.status_code == 409
    assert "Insufficient stock" in insufficient.json["error"]

    pdf_response = client.get(
        f"/api/invoices/{sale['invoice_number']}/pdf",
        headers=staff_headers,
    )
    assert pdf_response.status_code == 200
    assert pdf_response.mimetype == "application/pdf"
    assert pdf_response.data.startswith(b"%PDF")


def test_customer_payment_allocates_fifo_across_outstanding_invoices(client):
    owner_token = _token(client, "owner@example.com", "owner-password-123")
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    staff_token = _token(client, "staff@example.com", "staff-password-123")
    staff_headers = {"Authorization": f"Bearer {staff_token}"}
    product_response = client.post(
        "/api/operations/products",
        json={
            "product_code": "FIFO-001",
            "name": "FIFO Test Part",
            "category": "Filters",
            "brand": "Toyota",
            "unit_cost_lkr": 50,
            "retail_price_lkr": 100,
            "wholesale_price_lkr": 90,
            "initial_stock": 20,
            "minimum_stock_level": 1,
            "maximum_stock_level": 30,
        },
        headers=owner_headers,
    )
    assert product_response.status_code == 201
    product_id = product_response.json["item"]["id"]
    customer_response = client.post(
        "/api/operations/customers",
        json={"name": "FIFO Customer", "customer_type": "retail"},
        headers=staff_headers,
    )
    assert customer_response.status_code == 201
    customer_id = customer_response.json["item"]["id"]

    def create_invoice(key, quantity):
        response = client.post(
            "/api/sales",
            json={
                "idempotency_key": key,
                "customer_id": customer_id,
                "items": [{"product_id": product_id, "quantity": quantity}],
            },
            headers=staff_headers,
        )
        assert response.status_code == 201
        return response.json["sale"]

    oldest = create_invoice("fifo-invoice-oldest", 1)
    middle = create_invoice("fifo-invoice-middle", 2)
    current = create_invoice("fifo-invoice-current", 3)

    def record_customer_payment(invoice_number, amount, request_key):
        return client.post(
            f"/api/invoices/{invoice_number}/payments",
            json={
                "amount_lkr": amount,
                "payment_method": "cash",
                "payment_date": datetime.now(ZoneInfo("Asia/Colombo")).date().isoformat(),
                "reference_number": request_key,
                "allocation_scope": "customer_fifo",
            },
            headers={**staff_headers, "Idempotency-Key": request_key},
        )

    detail = client.get(f"/api/invoices/{current['invoice_number']}", headers=staff_headers)
    assert detail.status_code == 200
    assert detail.json["sale"]["previous_outstanding_lkr"] == 300
    assert detail.json["sale"]["total_customer_outstanding_lkr"] == 600

    smaller_than_oldest = record_customer_payment(current["invoice_number"], 40, "fifo-payment-001")
    assert smaller_than_oldest.status_code == 201
    assert smaller_than_oldest.json["allocations"] == [
        {
            "invoice_number": oldest["invoice_number"],
            "amount_lkr": 40,
            "amount_paid_lkr": 40,
            "balance_due_lkr": 60,
            "payment_status": "partially_paid",
        }
    ]
    replay = record_customer_payment(current["invoice_number"], 40, "fifo-payment-001")
    assert replay.status_code == 201
    assert replay.json["payments"][0]["id"] == smaller_than_oldest.json["payments"][0]["id"]

    settles_oldest = record_customer_payment(current["invoice_number"], 60, "fifo-payment-002")
    assert settles_oldest.status_code == 201
    assert settles_oldest.json["allocations"][0]["invoice_number"] == oldest["invoice_number"]
    assert settles_oldest.json["allocations"][0]["payment_status"] == "paid"

    spans_two_invoices = record_customer_payment(current["invoice_number"], 250, "fifo-payment-003")
    assert spans_two_invoices.status_code == 201
    assert [row["invoice_number"] for row in spans_two_invoices.json["allocations"]] == [
        middle["invoice_number"],
        current["invoice_number"],
    ]
    assert [row["amount_lkr"] for row in spans_two_invoices.json["allocations"]] == [200, 50]
    assert spans_two_invoices.json["allocations"][0]["payment_status"] == "paid"
    assert spans_two_invoices.json["allocations"][1]["payment_status"] == "partially_paid"
    payment_summary = spans_two_invoices.json["payment_summary"]
    assert payment_summary["previous_outstanding_balance_lkr"] == 200
    assert payment_summary["current_invoice_balance_before_payment_lkr"] == 300
    assert payment_summary["total_outstanding_before_payment_lkr"] == 500
    assert payment_summary["payment_received_today_lkr"] == 250
    assert payment_summary["total_customer_outstanding_after_payment_lkr"] == 250
    assert payment_summary["payment_status"] == "partially_paid"
    pdf_response = client.get(
        f"/api/invoices/{current['invoice_number']}/pdf?"
        + "&".join(
            f"payment_id={payment_id}"
            for payment_id in payment_summary["payment_ids"]
        ),
        headers=staff_headers,
    )
    assert pdf_response.status_code == 200
    assert pdf_response.mimetype == "application/pdf"
    assert pdf_response.data.startswith(b"%PDF")

    overpayment = record_customer_payment(current["invoice_number"], 251, "fifo-payment-over")
    assert overpayment.status_code == 400
    assert "exceeds" in overpayment.json["error"].lower()

    current_detail = client.get(
        f"/api/invoices/{current['invoice_number']}",
        headers=staff_headers,
    )
    assert current_detail.json["sale"]["amount_paid_lkr"] == 50
    assert current_detail.json["sale"]["balance_due_lkr"] == 250
    assert current_detail.json["sale"]["previous_outstanding_lkr"] == 0
    assert current_detail.json["sale"]["total_customer_outstanding_lkr"] == 250

    pays_exact_total = record_customer_payment(current["invoice_number"], 250, "fifo-payment-004")
    assert pays_exact_total.status_code == 201
    assert pays_exact_total.json["allocations"][0]["invoice_number"] == current["invoice_number"]
    assert pays_exact_total.json["allocations"][0]["payment_status"] == "paid"

    second_customer_response = client.post(
        "/api/operations/customers",
        json={"name": "No Previous Balance Customer", "customer_type": "retail"},
        headers=staff_headers,
    )
    second_customer_id = second_customer_response.json["item"]["id"]
    single_invoice_response = client.post(
        "/api/sales",
        json={
            "idempotency_key": "fifo-no-previous-invoice",
            "customer_id": second_customer_id,
            "items": [{"product_id": product_id, "quantity": 1}],
        },
        headers=staff_headers,
    )
    assert single_invoice_response.status_code == 201
    single_invoice = single_invoice_response.json["sale"]
    single_detail = client.get(
        f"/api/invoices/{single_invoice['invoice_number']}",
        headers=staff_headers,
    )
    assert single_detail.json["sale"]["previous_outstanding_lkr"] == 0
    assert single_detail.json["sale"]["total_customer_outstanding_lkr"] == 100
    too_much_for_single_invoice = record_customer_payment(
        single_invoice["invoice_number"],
        101,
        "fifo-single-overpayment",
    )
    assert too_much_for_single_invoice.status_code == 400
    pays_single_invoice = record_customer_payment(
        single_invoice["invoice_number"],
        100,
        "fifo-single-exact",
    )
    assert pays_single_invoice.status_code == 201
    assert pays_single_invoice.json["allocations"][0]["payment_status"] == "paid"


def test_management_crud_enforces_roles_and_preserves_inactive_records(client):
    owner_token = _token(client, "owner@example.com", "owner-password-123")
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    staff_token = _token(client, "staff@example.com", "staff-password-123")
    staff_headers = {"Authorization": f"Bearer {staff_token}"}

    product_payload = {
        "product_code": "OIL-001",
        "name": "Engine Oil Filter",
        "category": "Filters",
        "brand": "Toyota",
        "unit_cost_lkr": 1000,
        "retail_price_lkr": 1500,
        "wholesale_price_lkr": 1300,
        "initial_stock": 12,
        "minimum_stock_level": 2,
        "maximum_stock_level": 20,
    }
    assert client.post(
        "/api/operations/products",
        json=product_payload,
        headers=staff_headers,
    ).status_code == 403
    product_response = client.post(
        "/api/operations/products",
        json=product_payload,
        headers=owner_headers,
    )
    assert product_response.status_code == 201
    product_id = product_response.json["item"]["id"]
    assert product_response.json["item"]["current_stock"] == 12

    product_update = client.patch(
        f"/api/operations/products/{product_id}",
        json={"name": "Engine Oil Filter - Updated", "category": "Filters"},
        headers=owner_headers,
    )
    assert product_update.status_code == 200
    assert product_update.json["item"]["name"] == "Engine Oil Filter - Updated"
    assert client.delete(
        f"/api/operations/products/{product_id}",
        headers=owner_headers,
    ).status_code == 204
    listed_products = client.get("/api/operations/products", headers=owner_headers)
    assert listed_products.json["items"][0]["is_active"] is False

    customer_response = client.post(
        "/api/operations/customers",
        json={"name": "Colombo Motors", "customer_type": "wholesale"},
        headers=staff_headers,
    )
    assert customer_response.status_code == 201
    customer_id = customer_response.json["item"]["id"]
    customer_update = client.patch(
        f"/api/operations/customers/{customer_id}",
        json={"city": "Colombo", "customer_type": "retail"},
        headers=staff_headers,
    )
    assert customer_update.status_code == 200
    assert customer_update.json["item"]["city"] == "Colombo"
    assert customer_update.json["item"]["customer_type"] == "retail"

    supplier_payload = {
        "name": "Island Parts Supply",
        "city": "Colombo",
        "supplier_type": "Distributor",
        "payment_terms": "30 days",
    }
    assert client.post(
        "/api/operations/suppliers",
        json=supplier_payload,
        headers=staff_headers,
    ).status_code == 403
    supplier_response = client.post(
        "/api/operations/suppliers",
        json=supplier_payload,
        headers=owner_headers,
    )
    assert supplier_response.status_code == 201
    supplier_id = supplier_response.json["item"]["id"]
    assert client.patch(
        f"/api/operations/suppliers/{supplier_id}",
        json={"payment_terms": "45 days"},
        headers=owner_headers,
    ).json["item"]["payment_terms"] == "45 days"
    assert client.delete(
        f"/api/operations/suppliers/{supplier_id}",
        headers=owner_headers,
    ).status_code == 204
    listed_suppliers = client.get("/api/operations/suppliers", headers=owner_headers)
    assert listed_suppliers.json["items"][0]["is_active"] is False
