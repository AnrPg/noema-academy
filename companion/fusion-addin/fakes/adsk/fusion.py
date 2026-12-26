# Fake adsk.fusion: the enums the snapshot reads (values as in Autodesk's API reference; DesignTypes' numbers are not on
# its page, the snapshot only compares them by name) and Design.cast.
from .core import Obj


class DesignTypes:
    DirectDesignType = 0
    ParametricDesignType = 1


class DesignIntentTypes:  # January 2026
    PartDesignIntentType = 0
    AssemblyDesignIntentType = 1
    HybridDesignIntentType = 2


class FeatureHealthStates:
    HealthyFeatureHealthState = 0
    WarningFeatureHealthState = 1
    ErrorFeatureHealthState = 2
    SuppressedFeatureHealthState = 3
    RolledBackFeatureHealthState = 4
    UnknownFeatureHealthState = 5


class FeatureOperations:
    JoinFeatureOperation = 0
    CutFeatureOperation = 1
    IntersectFeatureOperation = 2
    NewBodyFeatureOperation = 3
    NewComponentFeatureOperation = 4


class CalculationAccuracy:
    LowCalculationAccuracy = 0
    MediumCalculationAccuracy = 1
    HighCalculationAccuracy = 2
    VeryHighCalculationAccuracy = 3


class JointTypes:
    RigidJointType = 0
    RevoluteJointType = 1
    SliderJointType = 2
    CylindricalJointType = 3
    PinSlotJointType = 4
    PlanarJointType = 5
    BallJointType = 6
    InferredJointType = 7


class Design:
    @staticmethod
    def cast(obj):
        return obj if isinstance(obj, Obj) and obj.objectType == "adsk::fusion::Design" else None
