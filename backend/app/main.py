from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from .config import settings
from .database import Base, engine, get_db
from .models import AlertStatus, PresenceAlert, Specialist
from .notifications import send_new_alert_email
from .realtime import manager
from .schemas import (
    AlertCreate, AlertOut, AlertUpdate, LocationCheckRequest, LocationCheckResponse,
    SpecialistCreate, SpecialistOut, SpecialistUpdate,
)
from .services import check_san_diego_boundary, reverse_geocode

Base.metadata.create_all(bind=engine)

app = FastAPI(title="Community Watch SD API", version="1.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def require_staff(x_staff_key: str = Header(default="")) -> None:
    if not x_staff_key or x_staff_key != settings.staff_access_key:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid staff access key")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/public-config")
def public_config() -> dict[str, str]:
    return {"copstop_complaint_url": settings.copstop_complaint_url}


@app.post("/location/check", response_model=LocationCheckResponse)
async def location_check(payload: LocationCheckRequest) -> LocationCheckResponse:
    try:
        inside, jurisdiction = await check_san_diego_boundary(payload.latitude, payload.longitude)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="City-boundary service is temporarily unavailable") from exc
    address = await reverse_geocode(payload.latitude, payload.longitude) if inside else None
    return LocationCheckResponse(
        inside_city=inside,
        approximate_address=address,
        jurisdiction=jurisdiction,
    )


@app.post("/alerts", response_model=AlertOut, status_code=201)
async def create_alert(payload: AlertCreate, background_tasks: BackgroundTasks, db: Session = Depends(get_db)) -> PresenceAlert:
    try:
        inside, _jurisdiction = await check_san_diego_boundary(payload.latitude, payload.longitude)
    except Exception as exc:
        raise HTTPException(status_code=503, detail="City-boundary service is temporarily unavailable") from exc
    if not inside:
        raise HTTPException(status_code=422, detail="The pin must be inside the City of San Diego")

    address = await reverse_geocode(payload.latitude, payload.longitude)
    alert = PresenceAlert(
        latitude=payload.latitude,
        longitude=payload.longitude,
        accuracy_meters=payload.accuracy_meters,
        approximate_address=address,
        category=payload.category,
        unit_count=payload.unit_count,
        note=payload.note,
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)
    alert_payload = AlertOut.model_validate(alert).model_dump(mode="json")
    await manager.broadcast({"type": "alert.created", "alert": alert_payload})
    background_tasks.add_task(
        send_new_alert_email,
        alert_id=alert.id,
        address=alert.approximate_address,
        latitude=alert.latitude,
        longitude=alert.longitude,
        category=getattr(alert.category, "value", alert.category) if alert.category else None,
        unit_count=getattr(alert.unit_count, "value", alert.unit_count) if alert.unit_count else None,
        note=alert.note,
        created_at=alert.created_at.isoformat(),
    )
    return alert


@app.get("/staff/alerts", response_model=list[AlertOut], dependencies=[Depends(require_staff)])
def list_alerts(
    alert_status: AlertStatus | None = Query(default=None, alias="status"),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> list[PresenceAlert]:
    statement = select(PresenceAlert).order_by(desc(PresenceAlert.created_at)).limit(limit)
    if alert_status:
        statement = statement.where(PresenceAlert.status == alert_status)
    return list(db.scalars(statement).all())


@app.patch("/staff/alerts/{alert_id}", response_model=AlertOut, dependencies=[Depends(require_staff)])
async def update_alert(alert_id: int, payload: AlertUpdate, db: Session = Depends(get_db)) -> PresenceAlert:
    alert = db.get(PresenceAlert, alert_id)
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(alert, field, value)
    db.add(alert)
    db.commit()
    db.refresh(alert)
    await manager.broadcast({"type": "alert.updated", "alert": AlertOut.model_validate(alert).model_dump(mode="json")})
    return alert


@app.get("/staff/specialists", response_model=list[SpecialistOut], dependencies=[Depends(require_staff)])
def list_specialists(include_inactive: bool = False, db: Session = Depends(get_db)) -> list[Specialist]:
    statement = select(Specialist).order_by(Specialist.active.desc(), Specialist.name.asc())
    if not include_inactive:
        statement = statement.where(Specialist.active.is_(True))
    return list(db.scalars(statement).all())


@app.post("/staff/specialists", response_model=SpecialistOut, status_code=201, dependencies=[Depends(require_staff)])
async def create_specialist(payload: SpecialistCreate, db: Session = Depends(get_db)) -> Specialist:
    specialist = Specialist(**payload.model_dump())
    db.add(specialist)
    db.commit()
    db.refresh(specialist)
    await manager.broadcast({"type": "specialist.created", "specialist": SpecialistOut.model_validate(specialist).model_dump(mode="json")})
    return specialist


@app.patch("/staff/specialists/{specialist_id}", response_model=SpecialistOut, dependencies=[Depends(require_staff)])
async def update_specialist(specialist_id: int, payload: SpecialistUpdate, db: Session = Depends(get_db)) -> Specialist:
    specialist = db.get(Specialist, specialist_id)
    if not specialist:
        raise HTTPException(status_code=404, detail="Specialist not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(specialist, field, value)
    db.add(specialist)
    db.commit()
    db.refresh(specialist)
    await manager.broadcast({"type": "specialist.updated", "specialist": SpecialistOut.model_validate(specialist).model_dump(mode="json")})
    return specialist


@app.websocket("/ws/staff/alerts")
async def staff_alert_socket(websocket: WebSocket, key: str = Query(default="")) -> None:
    if not key or key != settings.staff_access_key:
        await websocket.close(code=1008, reason="Invalid staff access key")
        return

    await manager.connect(websocket)
    try:
        await websocket.send_json({"type": "connected"})
        while True:
            # The client sends a small heartbeat. Receiving also lets us notice clean disconnects.
            await websocket.receive_text()
    except WebSocketDisconnect:
        await manager.disconnect(websocket)
    except Exception:
        await manager.disconnect(websocket)
